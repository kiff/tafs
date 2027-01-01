import Foundation

/// tafs cloud: the calls that start, follow, chat with and remove tafs, which run on
/// kiff/agents; the phone never holds a taf's key.
/// It keeps no accounts: every call carries the person's KIFF session, and tafs cloud
/// asks KIFF who that is.
@MainActor
final class TafsCloud {
    struct CloudError: Error, Equatable, LocalizedError {
        let status: Int
        let message: String
        /// The runs that keep a switch from beginning, when tafs cloud names them (kiff/tafs#206).
        var blocking: [BlockingRun] = []
        /// What tafs cloud says is wrong, written for the owner (a run kiff/agents refused, a
        /// switch a run blocks), when it says it.
        var words: String? = nil
        /// tafs cloud's code for the refusal, when it gives one ("held_full").
        var code: String? = nil
        /// For a refusal because of a halt: whether the whole `account` is halted or the `taf`
        /// on its own, as tafs cloud says. Nil for any other refusal, and for a value this app
        /// doesn't know.
        var halted: String? = nil
        /// The AI-data consent's screen, when the refusal carries it: a turn refused for want of
        /// it (`ai_consent_required`), or an older screen's yes refused for newer words.
        var consent: AIConsent? = nil
        /// For 409 `cards_in_force`: the Cards KIFF still holds in force, by id.
        var cards: [String] = []
        /// tafs cloud's sentence for a refused voice call, in the app's language (docs/voice.md, A call), to show as it is.
        var line: String? = nil
        /// tafs cloud's words first, on every path that shows the error (kiff/tafs#397); the
        /// app's own line for the status only without them.
        var errorDescription: String? { words ?? message }
    }

    /// tafs cloud's refusal: its words, and the runs in the way when it names them (kiff/tafs#206).
    static func refusal(_ status: Int, _ data: Data) -> CloudError {
        struct Body: Decodable { let error: String?; let blocking: [BlockingRun]?; let words: String?; let code: String?; let halted: String?; let cards: [String]?; let line: String? }
        struct Consent: Decodable { let consent: AIConsent? }
        let body = try? JSONDecoder().decode(Body.self, from: data)
        // The consent's words, read on their own, so one that doesn't read leaves the rest of the refusal:
        // with a refused turn, and with an older screen's refused yes (409), which carries the new words.
        let consent = (try? JSONDecoder().decode(Consent.self, from: data))?.consent
        // An id already used for another message (docs/api.md, "One message, sent once") comes with no words:
        // the shared line says it, and to send it again as a new message.
        let words = body?.words ?? (body?.code == dedupKeyConflict ? Words.Error.sentWithOtherText : nil)
        let error = CloudError(status: status, message: body?.error ?? Words.Error.cloudAnswered(status: "\(status)"), blocking: body?.blocking ?? [], words: words,
                               code: body?.code, halted: body?.halted.flatMap { ["account", "taf"].contains($0) ? $0 : nil }, consent: consent,
                               cards: body?.cards ?? [], line: body?.line.flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 })
        // Every route that would start a model turn can refuse this way: said once here, so the
        // consent screen shows wherever the person tried, with nothing wired per call.
        if body?.code == aiConsentRequired, let consent, consent.drawable {
            NotificationCenter.default.post(name: .aiConsentRequired, object: consent)
        }
        return error
    }

    /// tafs cloud's code for a model turn refused for want of the AI-data consent.
    nonisolated static let aiConsentRequired = "ai_consent_required"

    /// A run in the way of an install (kiff/tafs#206): one at work, or one waiting on the owner.
    struct BlockingRun: Decodable, Equatable {
        let run: String
        let session: String
        let status: String
        let trigger: String?
    }

    /// A taf as tafs cloud runs it.
    struct CloudTaf: Decodable, Equatable, Identifiable {
        let id: String
        let name: String
        let job: String
        /// The KIFF agent it acts as: the holder of its Cards.
        let kiffAgent: String?
        let status: String
        let nextRun: Date?
        let lastRun: Date?
        /// It works from its chat (kiff/tafs#138): its tools can't find its work, so no
        /// schedule runs it, and there's nothing to run now or pause.
        var unscheduled: Bool?
        /// Where its results go that tafs cloud delivers: `door_reply`, `app`, `owner_email`.
        var results: [JSONValue]?
        var timeZoneWords: String? = nil
        var scheduleTimeZone: String? = nil
        var scheduleTimeZoneWords: String? = nil
        /// The next run in the person's language, with its weekday when it isn't today ("Next run
        /// Mon 08:00"): drawn as is, never a bare time that reads as tomorrow.
        var nextRunWords: String? = nil
        /// When it last changed (a version, its Card or a setting), as Home says; not read from a taf's own record.
        var lastChange: Date? = nil
        /// Its labels by id, as Home says; not read from a taf's own record.
        var labels: [String] = []
        /// Whether it belongs in the sidebar now, as Home says (`relevant_now`, kiff/tafs#1320); nil from a
        /// tafs cloud that doesn't send it, when the app's own rule decides (`AppModel.relevantNow`).
        var relevantNow: Bool? = nil
        /// Whether this person may send in its chat, as Home says (`may_ask`, KIFF's `use`, which tafs cloud holds a message there
        /// to): an `ask_taf` card hands into it only then. Not read from a taf's own record; false where Home doesn't say.
        var mayAsk: Bool = false

        enum CodingKeys: String, CodingKey {
            case id, name, job, status, unscheduled, results
            case kiffAgent = "kiff_agent", nextRun = "next_run", lastRun = "last_run", nextRunWords = "next_run_words"
            case timeZoneWords = "time_zone_words", scheduleTimeZone = "schedule_time_zone"
            case scheduleTimeZoneWords = "schedule_time_zone_words"
        }

        var worksFromChat: Bool { unscheduled == true }

        var paused: Bool { status == "paused" }
    }

    struct Run: Decodable, Equatable {
        let session: String?
        let at: Date
        let error: String?
    }

    struct Report: Decodable, Equatable {
        let status: String
        let text: String
    }

    let baseURL: URL
    /// tafs-cloud-stream: the one route whose answer streams (#60).
    let streamURL: URL
    var token: String?
    let session: URLSession

    /// This device's IANA time zone goes with every request to tafs cloud (`X-Time-Zone`), as Android's: a call's start and
    /// a taf's message included, so the taf and its voice say dates and times where the person is, never in UTC. tafs
    /// cloud checks the zone and falls back to the account's. Tests set another device's zone here.
    nonisolated static let timeZoneHeader = "X-Time-Zone"
    nonisolated(unsafe) static var deviceTimeZone: () -> String = { TimeZone.current.identifier }
    /// This app and its build, on every request to tafs cloud (`X-Tafs-App: <platform>/<build>`, docs/voice.md): tafs cloud
    /// offers Talk, and a call's turns in the chat, only from builds that read them. An iPhone or iPad says `ios`. The Mac
    /// App Store app built from this code says `maccatalyst`: its builds are numbered apart from the iPhone's and from the
    /// native Mac app's (`macos`), so it never borrows either's minimum, and until tafs cloud names it, it's offered
    /// nothing new. The build is the bundle's own (`CFBundleVersion`), `0` with none. Never to KIFF or planque. Tests set
    /// another app here.
    nonisolated static let appHeader = "X-Tafs-App"
    nonisolated(unsafe) static var app: () -> String = {
        #if targetEnvironment(macCatalyst)
        let platform = "maccatalyst"
        #else
        let platform = "ios"
        #endif
        return "\(platform)/\((Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String) ?? "0")"
    }

    /// Keeps the server's representation validator; 304 leaves cached pages intact.
    func representation(_ path: String, etag: String? = nil, headers: [String: String] = [:]) async throws -> (Data?, String?) {
        guard let url = URL(string: path, relativeTo: baseURL), let token else { throw CloudError(status: 401, message: Words.Error.signInFirst) }
        // The session's token goes to tafs cloud only: never to a host an absolute or `//host` path names.
        guard Self.sameOrigin(url, as: baseURL) else { throw CloudError(status: 0, message: Words.Error.badPath) }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData)
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue(KIFFClient.acceptLanguageHeader, forHTTPHeaderField: "Accept-Language")
        request.setValue(Self.deviceTimeZone(), forHTTPHeaderField: Self.timeZoneHeader)
        request.setValue(Self.app(), forHTTPHeaderField: Self.appHeader)
        request.setValue(etag, forHTTPHeaderField: "If-None-Match")
        for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
        let (data, response) = try await session.data(for: request)
        let http = response as? HTTPURLResponse
        let status = http?.statusCode ?? 0
        let tag = http?.value(forHTTPHeaderField: "ETag") ?? etag
        if status == 304 { return (nil, tag) }
        guard (200..<300).contains(status) else {
            DriveDiagnostics.shared.failed(method: "GET", path: path, status: status)
            throw Self.refusal(status, data)
        }
        return (data, tag)
    }

    nonisolated static let defaultURL = URL(string: "https://cloud.tafs.kiff.dev")!
    /// Straight to the function, in eu-west-1: a run streams for minutes, longer than a CDN waits between bytes.
    nonisolated static let defaultStreamURL = URL(string: "https://ghjfunc5ppretjo22bl5izlnya0zrocm.lambda-url.eu-west-1.on.aws")!

    init(baseURL: URL = TafsCloud.defaultURL, streamURL: URL? = nil, token: String? = nil, session: URLSession = .shared) {
        self.baseURL = baseURL
        // A test's cloud streams from its own host.
        self.streamURL = streamURL ?? (baseURL == TafsCloud.defaultURL ? TafsCloud.defaultStreamURL : baseURL)
        self.token = token
        self.session = session
    }

    func tafs() async throws -> [CloudTaf] {
        try await listing().tafs
    }

    /// A taf whose removal began and didn't finish: archived, so no longer listed as a taf.
    struct PendingRemoval: Decodable, Equatable, Identifiable {
        let id: String
        let name: String
    }

    /// One holder of Cards on the home list, as tafs cloud makes it from its records and
    /// KIFF's Cards and held calls (#91): the app shows it and combines nothing itself.
    struct HomeTaf: Decodable, Equatable {
        /// An amount and what KIFF says it means ("EUR", 2); no unit for a bare number.
        struct Amount: Decodable, Equatable {
            let minor: Int64
            let unit: String?
            let scale: Int
        }

        /// A window in the owner's words, as tafs cloud sends them: shown as they are.
        struct WindowWords: Decodable, Equatable, Sendable {
            let each: String
            let now: String
        }

        struct Rule: Decodable, Equatable {
            let action: String
            let label: String
            let outside: String
            let perAction: Amount?
            let perWindow: Amount?
            let countPerWindow: Int?
            let window: String
            var windowWords: WindowWords?
            /// Of perWindow, the extra room KIFF says is active, the Card's own limit, and when
            /// the room ends, as tafs cloud passes them on from KIFF (the 755 retest).
            var extraRoom: Amount?
            var baseLimit: Amount?
            var roomWindowEnd: Date?

            enum CodingKeys: String, CodingKey {
                case action, label, outside, window
                case windowWords = "window_words"
                case perAction = "per_action", perWindow = "per_window", countPerWindow = "count_per_window"
                case extraRoom = "extra_room", baseLimit = "base_limit", roomWindowEnd = "room_window_end"
            }
        }

        /// A Card's total for its window and what it has used; no use when KIFF couldn't read it.
        /// Sendable said outright: a generic type isn't taken as Sendable on its own.
        struct Total<Value: Decodable & Equatable & Sendable>: Decodable, Equatable, Sendable {
            let limit: Value
            let used: Value?
            let window: String
            var windowWords: WindowWords?
            /// Of limit, the extra room KIFF says is active, the Card's own limit, and when the
            /// room ends (the 755 retest).
            var extraRoom: Value?
            var baseLimit: Value?
            var roomWindowEnd: Date?
            /// What of its use is from calls the tool refused, which count until KIFF can
            /// confirm nothing moved, in KIFF's words; none without any.
            var pendingText: String?
            /// Why its amount has no currency, in KIFF's words, when a tool the Card grants
            /// isn't connected any more ("Its currency comes from …, which isn't connected.");
            /// and those tools. None otherwise.
            var unitWords: String?
            var unitMissing: UnitMissing?
            /// What's left of `limit` this window, as KIFF says it (never below zero): none where KIFF read no use.
            var remaining: Value?

            struct UnitMissing: Decodable, Equatable, Sendable {
                var tools: [String] = []
                var connected = false
            }

            enum CodingKeys: String, CodingKey {
                case limit, used, window
                case windowWords = "window_words"
                case extraRoom = "extra_room", baseLimit = "base_limit", roomWindowEnd = "room_window_end"
                case pendingText = "pending_text"
                case unitWords = "unit_words", unitMissing = "unit_missing"
                case remaining
            }
        }

        /// One KIFF Card on its own (kiff/tafs#211).
        struct CardView: Decodable, Equatable {
            let id: String
            let title: String
            /// As KIFF names it; empty for every environment.
            let environment: String
            /// Production, or every environment: what the taf does for real.
            let live: Bool
            let active: Bool
            let expires: Date?
            let rules: [Rule]
            let total: Total<Amount>?
            let calls: Total<Int>?
            /// How this is counted: each tool's lines in KIFF's words, as the owner approved
            /// them; nil when KIFF has none.
            var counted: [Counted]? = nil
            /// Its totals for each item apart, in tafs cloud's words; nil without any.
            var eachItem: [String]? = nil
            /// The Card in force in KIFF's own words, as its owner signed it: what it opens, its purchase rule, its
            /// totals, as KIFF's mandates read sends them. Nil from a tafs cloud or a KIFF that sends none.
            var lines: SignedLines? = nil
            /// A draft's several Cards shown as one: each Card's own lines in KIFF's words, never merged, so a
            /// limit on each reads on each. Nil for a single Card.
            var cards: Grouped? = nil
            /// A grouped view's KIFF Card ids, every one it shows; nil for a single Card. All or nothing, as `lines`.
            var ids: SignedLines? = nil

            enum CodingKeys: String, CodingKey {
                case id, title, environment, live, active, expires, rules, total, calls, counted, lines, cards, ids
                case eachItem = "each_item"
            }

            /// A grouped view's Cards, read leniently: a field of another shape is none, never the view unread.
            struct Grouped: Decodable, Equatable {
                let values: [OneCard]
                init(values: [OneCard]) { self.values = values }
                init(from decoder: Decoder) throws { values = (try? [OneCard](from: decoder)) ?? [] }
            }

            /// One Card of a grouped view: its id and its lines.
            struct OneCard: Decodable, Equatable {
                var id: String? = nil
                var lines: SignedLines? = nil
                init(id: String? = nil, lines: SignedLines? = nil) { self.id = id; self.lines = lines }
                /// Read leniently, as its lines are: an entry of another shape is a Card with none.
                init(from decoder: Decoder) throws {
                    guard let c = try? decoder.container(keyedBy: CodingKeys.self) else { return }
                    id = try? c.decodeIfPresent(String.self, forKey: .id)
                    lines = try? c.decodeIfPresent(SignedLines.self, forKey: .lines)
                }
                enum CodingKeys: String, CodingKey { case id, lines }
            }

            /// KIFF's lines, all or nothing: a list where every entry is text, else none (an entry that isn't text,
            /// or a field of another shape), so the app's own words show and a Card is never drawn with one of its
            /// lines left out. The Card itself is still read.
            struct SignedLines: Decodable, Equatable {
                let values: [String]
                init(values: [String]) { self.values = values }
                init(from decoder: Decoder) throws { values = (try? [String](from: decoder)) ?? [] }
            }
        }

        /// One tool of a Card, and how KIFF counts it.
        struct Counted: Decodable, Equatable {
            let tool: String
            let title: String
            let lines: [String]
        }

        struct CardSummary: Decodable, Equatable {
            /// The live Cards: what revoking stops.
            let ids: [String]
            let active: Bool
            let expires: Date?
            let tools: [String]
            let rules: [Rule]
            let used: [String: Amount]
            let usageUnknown: [String]
            /// Each Card on its own, the live ones first; nil from an older tafs cloud.
            var cards: [CardView]? = nil

            enum CodingKeys: String, CodingKey {
                case ids, active, expires, tools, rules, used, cards, usageUnknown = "usage_unknown"
            }
        }

        /// tafs cloud's id; nil for an agent tafs doesn't run.
        let id: String?
        let name: String
        let job: String?
        /// It works from its chat, with no schedule (kiff/tafs#138, items 43 and 55).
        var unscheduled: Bool? = nil
        /// Its job in words (kiff/tafs#167); absent for an agent tafs doesn't run.
        var jobSummary: String? = nil
        let kiffAgent: String
        let status: String?
        let nextRun: Date?
        let lastRun: Date?
        /// When it last changed (a version, its Card or a setting), an ISO time; read leniently (any shape, never
        /// failing Home's read) into `CloudTaf.lastChange`.
        var lastChange: JSONValue? = nil
        /// Its labels by id (docs/labels.md), only on a taf that has any; missing is none.
        var labels: LabelIDs? = nil
        /// Whether it belongs in the sidebar now, tafs cloud's call on its own clock (`relevant_now`); read leniently:
        /// anything but a true or false is none, and the app's rule decides.
        var relevantNow: JSONValue? = nil
        /// Whether this person may send in its chat, tafs cloud's one answer (`may_ask`); read leniently: only a true says so.
        var mayAsk: JSONValue? = nil
        let color: Int
        /// working, paused, waiting, idle (an agent tafs doesn't run) or stopped (no active Card).
        let state: String
        /// Its calls held for the owner.
        let waiting: Int
        let card: CardSummary
        /// Its open trial (kiff/tafs#173), its own entry in the menu.
        var trial: OpenTrial? = nil
        /// Its doors, for its avatar's rim; absent when it has none.
        var doors: [DoorLight]? = nil
        var avatarRim: AvatarRim? = nil
        var timeZoneWords: String? = nil
        var scheduleTimeZone: String? = nil
        var scheduleTimeZoneWords: String? = nil
        /// Where its results go that tafs cloud delivers (`door_reply`, `app`, `owner_email`), live:
        /// what Results go to's switches show.
        var results: [JSONValue]? = nil
        /// Its health, with tafs cloud's lines and fixes; nil when it couldn't be read in time.
        var health: Health? = nil
        /// Where its work stands, as the list sends it (`work: {status, line}`): an idle taf that
        /// isn't healthy says its first reason here, where it would say its next run.
        var work: TafWork.Summary? = nil
        /// tafs cloud's words for its next run, with the day when it isn't today ("Next run Mon 08:00").
        var nextRunWords: String? = nil
        /// Another agent whose setup stopped partway (docs/tafs.md): Coach drafted it and its Card
        /// is signed, but no taf was made. Coach's taf, the chat where it stopped, and the row's words.
        var finish: Finish? = nil

        /// The way back to a taf whose setup stopped partway. Anything that isn't one reads as
        /// empty, never failing the list.
        struct Finish: Codable, Hashable {
            var taf = ""
            var session = ""
            var words = ""
            init(taf: String = "", session: String = "", words: String = "") { self.taf = taf; self.session = session; self.words = words }
            init(from decoder: Decoder) throws {
                guard let c = try? decoder.container(keyedBy: CodingKeys.self) else { return }
                func text(_ k: CodingKeys) -> String { ((try? c.decodeIfPresent(String.self, forKey: k)) ?? nil)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "" }
                taf = text(.taf); session = text(.session); words = text(.words)
            }
            enum CodingKeys: String, CodingKey { case taf, session, words }
            /// One the app can open: a chat and its words.
            var usable: Bool { !taf.isEmpty && !session.isEmpty && !words.isEmpty }
        }

        enum CodingKeys: String, CodingKey {
            case id, name, job, status, color, state, waiting, card, unscheduled, trial, doors, results, health, work, finish
            case nextRunWords = "next_run_words"
            case avatarRim = "avatar_rim"
            case timeZoneWords = "time_zone_words", scheduleTimeZone = "schedule_time_zone"
            case scheduleTimeZoneWords = "schedule_time_zone_words"
            case kiffAgent = "kiff_agent", nextRun = "next_run", lastRun = "last_run", jobSummary = "job_summary"
            case lastChange = "last_change"
            case labels
            case relevantNow = "relevant_now"
            case mayAsk = "may_ask"
        }

        /// tafs cloud's record of it, for its chat, runs and schedule; nil for another agent.
        var cloudTaf: CloudTaf? {
            // With unscheduled, or the taf page offers Run now and Pause a taf that works from
            // its chat can't take (kiff/tafs#206 section 2).
            id.map { CloudTaf(id: $0, name: name, job: job ?? "", kiffAgent: kiffAgent, status: status ?? "active", nextRun: nextRun, lastRun: lastRun,
                              unscheduled: unscheduled, results: results, timeZoneWords: timeZoneWords, scheduleTimeZone: scheduleTimeZone, scheduleTimeZoneWords: scheduleTimeZoneWords,
                              nextRunWords: nextRunWords, lastChange: { if case .string(let s)? = lastChange { return Self.time(s) }; return nil }(),
                              labels: labels?.ids ?? [],
                              relevantNow: { if case .bool(let b)? = relevantNow { return b }; return nil }(),
                              mayAsk: { if case .bool(true)? = mayAsk { return true }; return false }()) }
        }

        /// An ISO time as tafs cloud writes it, with or without fractions of a second; anything else is none.
        static func time(_ s: String) -> Date? {
            let f = ISO8601DateFormatter()
            f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            if let d = f.date(from: s) { return d }
            f.formatOptions = [.withInternetDateTime]
            return f.date(from: s)
        }
    }

    /// The home list: the account's tafs, its other agents with Cards (listed apart), and
    /// the removals still to finish.
    struct Home: Decodable, Equatable {
        let tafs: [HomeTaf]
        let others: [HomeTaf]
        let removing: [PendingRemoval]
        /// The doors tafs cloud offers here (docs/doors.md); absent when none, and the app shows no Doors.
        var doorsOffered: [String]? = nil
        var cardUnitExceptions: [CardUnitException]? = nil
        /// The steps tafs handed the person, oldest first (docs/api.md › Your step); absent when none.
        var yourSteps: [YourStep]? = nil
        /// Coach's chats waiting on their person (`coach_waiting`), oldest first.
        var coachWaiting: [CoachWaiting]? = nil
        /// "Set all aside" (`coach_waiting_clear`), for two or more waiting chats; absent, none.
        var coachWaitingClear: CoachWaitingClear? = nil
        /// The runs waiting on their taf's question (`replies_waiting`), oldest first, one per run; absent, none.
        var repliesWaiting: RepliesWaiting? = nil
        /// Everything that waits for the person, counted by tafs cloud with its words; absent
        /// when KIFF's "Did this happen?" can't be read, and the app counts what it has.
        var needsYou: NeedsYou? = nil
        /// The tafs whose setup stopped partway, listed among the tafs (docs/tafs.md); nil from a
        /// tafs cloud from before it, whose `others` are drawn as before. With it, `others` only
        /// repeats them for older apps, and isn't drawn.
        var settingUp: [SettingUp]? = nil
        /// Home's line, counted by tafs cloud with its words (the tafs at work; with none, the
        /// tafs ready to work from their chat); nil when it sent none, and the app counts its own.
        var headline: Headline? = nil
        /// The account's labels, in the order to show them (docs/labels.md); absent with no labelled taf,
        /// and the apps draw no filter row.
        var labels: LabelList? = nil
        /// The words for the labels' first chip ("All").
        var labelsWords: LabelsWords? = nil
        /// The saved sign-ins that need the person, soon or stopped (docs/api.md, "Needs you, and the run that waits"),
        /// each read on its own; absent from a tafs cloud before them, or with none.
        var signIns: SignInNeeds? = nil
        /// Apps whose sign-in ended, for a taf this person manages (`reconnects`, read with `can=reconnect`); absent from
        /// a tafs cloud before them, or with none.
        var reconnects: Reconnects? = nil
        /// Questions that ran out, of the last week (`ran_out`, read with `can=ran_out`, docs/api.md): absent from a tafs cloud
        /// before them, with none, or for somebody who answers no held calls.
        var ranOut: RanOuts? = nil
        /// tafs cloud couldn't read them (`ran_out_unread`): never the same as none.
        var ranOutUnread: RanOutUnread? = nil
        /// Needs you's one order (`needs_you_order`, `NeedsYouOrder`): absent from a tafs cloud before it, and the page keeps its own.
        var needsYouOrder: NeedsYouOrderRead? = nil
        /// How the apps move the mascot (`look.mascot_motion`), the same for every account: absent from a tafs cloud before
        /// it, and the app moves it `simple`.
        var look: Look? = nil

        /// Home's look: only how the mascot moves. Read leniently, so a look of another shape is no look, never a failed Home.
        struct Look: Decodable, Equatable {
            var mascotMotion: MascotMotion = .simple
            init(mascotMotion: MascotMotion = .simple) { self.mascotMotion = mascotMotion }
            enum CodingKeys: String, CodingKey { case mascotMotion = "mascot_motion" }
            init(from decoder: Decoder) throws {
                guard let c = try? decoder.container(keyedBy: CodingKeys.self) else { return }
                mascotMotion = MascotMotion(served: (try? c.decodeIfPresent(String.self, forKey: .mascotMotion)) ?? nil)
            }
        }

        /// tafs cloud's line for Home, drawn as sent.
        struct Headline: Decodable, Equatable {
            var words = ""
            init(words: String) { self.words = words }
            enum CodingKeys: String, CodingKey { case words }
            init(from decoder: Decoder) throws {
                // A headline that isn't one reads as wordless, never failing Home's read.
                guard let c = try? decoder.container(keyedBy: CodingKeys.self) else { return }
                words = (((try? c.decodeIfPresent(String.self, forKey: .words)) ?? nil) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            }
        }

        /// tafs cloud's words for Home's line; nil when it sent none the app can draw.
        var headlineWords: String? { headline.flatMap { $0.words.isEmpty ? nil : $0.words } }

        /// A taf whose setup stopped partway: the name Coach gave it, and for the person whose
        /// Coach chat it was, the chat that finishes it.
        struct SettingUp: Decodable, Equatable {
            /// Discard, for the person whose setup it was: tafs cloud's words for the button and
            /// its confirmation. Anyone else gets none.
            struct Discard: Codable, Hashable {
                var button = ""
                var title = ""
                var text = ""
                var yes = ""
                var no = ""
                init(button: String = "", title: String = "", text: String = "", yes: String = "", no: String = "") {
                    self.button = button; self.title = title; self.text = text; self.yes = yes; self.no = no
                }
                enum CodingKeys: String, CodingKey { case button, title, text, yes, no }
                init(from decoder: Decoder) throws {
                    guard let c = try? decoder.container(keyedBy: CodingKeys.self) else { return }
                    func w(_ k: CodingKeys) -> String { (((try? c.decodeIfPresent(String.self, forKey: k)) ?? nil) ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }
                    button = w(.button); title = w(.title); text = w(.text); yes = w(.yes); no = w(.no)
                }
                /// One the app can draw: a button and its yes.
                var usable: Bool { !button.isEmpty && !yes.isEmpty }
            }
            private struct DiscardField: Decodable {
                let words: Discard?
                /// The agent's Cards to revoke first, by id: plain ids, or `{id}` each.
                let cards: [String]?
                private struct Ref: Decodable { let id: String? }
                enum CodingKeys: String, CodingKey { case words, cards }
                init(from decoder: Decoder) throws {
                    let c = try decoder.container(keyedBy: CodingKeys.self)
                    words = try? c.decodeIfPresent(Discard.self, forKey: .words)
                    if let ids = try? c.decodeIfPresent([String].self, forKey: .cards) { cards = ids }
                    else { cards = (try? c.decodeIfPresent([Ref].self, forKey: .cards))?.flatMap { $0.compactMap(\.id) } }
                }
            }
            var name = ""
            var kiffAgent = ""
            var color = 0
            var finish: HomeTaf.Finish?
            var discard: Discard?
            /// The agent's Cards, as `discard` names them; nil when it names none.
            var discardCards: [String]?
            enum CodingKeys: String, CodingKey { case name, color, finish, discard, kiffAgent = "kiff_agent" }
            init(from decoder: Decoder) throws {
                // An item that isn't one reads as nameless and is skipped, never failing Home's read.
                guard let c = try? decoder.container(keyedBy: CodingKeys.self) else { return }
                name = ((try? c.decodeIfPresent(String.self, forKey: .name)) ?? nil) ?? ""
                kiffAgent = ((try? c.decodeIfPresent(String.self, forKey: .kiffAgent)) ?? nil) ?? ""
                color = ((try? c.decodeIfPresent(Int.self, forKey: .color)) ?? nil) ?? 0
                finish = (try? c.decodeIfPresent(HomeTaf.Finish.self, forKey: .finish)).flatMap { $0 }.flatMap { $0.usable ? $0 : nil }
                let field = (try? c.decodeIfPresent(DiscardField.self, forKey: .discard)) ?? nil
                discard = field?.words.flatMap { $0.usable ? $0 : nil }
                discardCards = field?.cards
            }
        }

        enum CodingKeys: String, CodingKey {
            case settingUp = "setting_up"
            case tafs, others, removing, doorsOffered = "doors_offered"
            case cardUnitExceptions = "card_unit_exceptions"
            case yourSteps = "your_steps"
            case coachWaiting = "coach_waiting"
            case coachWaitingClear = "coach_waiting_clear"
            case repliesWaiting = "replies_waiting"
            case needsYou = "needs_you"
            case headline, labels
            case labelsWords = "labels_words"
            case signIns = "sign_ins"
            case reconnects
            case ranOut = "ran_out"
            case ranOutUnread = "ran_out_unread"
            case needsYouOrder = "needs_you_order"
            case look
        }
    }

    struct NeedsYou: Decodable, Equatable {
        let count: Int
        let words: String
    }

    func home() async throws -> Home {
        // `can=reconnect`: this app draws Needs you's reconnects, so tafs cloud lists and counts them. `ran_out`: it draws the
        // questions that ran out too. One `can`, its values by commas, as tafs cloud reads it.
        try await send("GET", "/v1/home?can=reconnect,ran_out")
    }

    /// What happened in tafs itself (kiff/tafs#236, items 15 and 19): a halt or resume, a
    /// knock at a door and what the owner did with it, a door's removal. Newest first.
    struct AccountEvent: Decodable, Equatable {
        let at: Date
        let kind: String
        /// The taf's id in tafs cloud; nil for all of the account's tafs.
        var taf: String? = nil
        var name: String? = nil
        var app: String? = nil
        var from: String? = nil
    }

    func events() async throws -> [AccountEvent] {
        struct Response: Decodable { let events: [AccountEvent] }
        let r: Response = try await send("GET", "/v1/events")
        return r.events
    }

    /// The account's balance now, in tafs cloud's words (docs/accounts.md › The balance read):
    /// for Plan & usage, Settings' Plan card and Home. The app draws the words as they are,
    /// with a bar at `meter_pct`, and offers Raise the limit and buying only where tafs cloud
    /// says so. Lenient: a field it can't read is left out, never the read.
    struct Balance: Decodable, Equatable {
        /// Raise the limit, as offered: its words, and the limit now, which the raise sends back, in `currency`'s
        /// smallest unit.
        struct Offer: Decodable, Equatable {
            let words: String
            var fromCents: Int? = nil
            /// The limit's currency (ISO 4217), which tafs cloud words every amount in. None from a tafs cloud before it:
            /// the limit now isn't shown, never in a currency the app assumes.
            var currency: String? = nil
            enum CodingKeys: String, CodingKey { case words, fromCents = "from_cents", currency }

            /// The limit now, formatted by the app in its own language: none without both the figure and a currency.
            var limitNow: Money? {
                guard let fromCents, fromCents >= 0, let currency,
                      currency.range(of: #"^[A-Z]{3}$"#, options: .regularExpression) != nil,
                      let digits = Self.minorDigits(currency) else { return nil }
                return Money(minor: Int64(fromCents), currency: currency, scale: digits)
            }

            /// How many digits a currency's smallest unit has: ISO 4217's exponent, which tafs cloud counts `from_cents` in, from
            /// the shared table (`CurrencyDigits`), never the formatter's display digits or the platform's list. Nil for a code
            /// ISO gives no digits, or doesn't list: the limit isn't drawn, never at a guessed 2.
            static func minorDigits(_ currency: String) -> Int? { CurrencyDigits.of(currency) }

            /// Raise is offered, and signed, only with the limit now drawn, as Windows and Linux: the signature covers
            /// `from_cents`, so it's never signed without the line that shows it.
            var drawn: Bool { limitNow != nil }

            /// "The spend limit is €1,200.00 now.", when tafs cloud names the currency.
            var limitNowLine: String? {
                limitNow.map { Words.Usage.RaiseLimit.from(amount: $0.figure) }
            }
        }
        /// What the store may sell this person now: Solo, on an account with no plan billed,
        /// and packs of credits while Solo runs.
        struct Buy: Decodable, Equatable {
            /// The First month pack, which an account buys once: set only while it's offered
            /// (while Solo runs). `ready` false is a tafs cloud from before, where it couldn't
            /// be bought yet: the app shows no such pack.
            struct FirstMonth: Decodable, Equatable {
                var ready = false
                init(ready: Bool = false) { self.ready = ready }
                init(from decoder: Decoder) throws {
                    let c = try decoder.container(keyedBy: CodingKeys.self)
                    ready = ((try? c.decodeIfPresent(Bool.self, forKey: .ready)) ?? nil) ?? false
                }
                enum CodingKeys: String, CodingKey { case ready }
            }
            var solo = false
            var packs = false
            /// Solo Plus and Solo Max may be bought (`tiers`): only tafs cloud's own `true`, passed through from KIFF's
            /// `can_buy.tiers`. Anything else, or none (a tafs cloud from before), offers no plan beside Solo.
            var tiers = false
            var firstMonth: FirstMonth? = nil
            /// What Coach's help includes (`coach`): tafs cloud's sentence for under the Solo
            /// offer, as kiff.dev says it. Nil from a tafs cloud that sends none, or a blank one.
            var coach: String? = nil
            init(solo: Bool = false, packs: Bool = false, tiers: Bool = false, firstMonth: FirstMonth? = nil, coach: String? = nil) {
                self.solo = solo; self.packs = packs; self.tiers = tiers; self.firstMonth = firstMonth; self.coach = coach
            }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                solo = Self.offered(c, .solo)
                packs = Self.offered(c, .packs)
                tiers = ((try? c.decodeIfPresent(Bool.self, forKey: .tiers)) ?? nil) == true
                firstMonth = (try? c.decodeIfPresent(FirstMonth.self, forKey: .firstMonth)) ?? nil
                coach = ((try? c.decodeIfPresent(String.self, forKey: .coach)) ?? nil)
                    .flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 }
            }
            /// The First month pack can be bought now.
            var firstMonthReady: Bool { firstMonth?.ready == true }
            /// `true`, or anything set that isn't `false` (a list of products), offers it.
            private static func offered(_ c: KeyedDecodingContainer<CodingKeys>, _ k: CodingKeys) -> Bool {
                if let b = try? c.decodeIfPresent(Bool.self, forKey: k) { return b }
                guard c.contains(k), (try? c.decodeNil(forKey: k)) == false else { return false }
                return true
            }
            enum CodingKeys: String, CodingKey { case solo, packs, tiers, firstMonth = "first_month", coach }
        }
        struct Line: Decodable, Equatable {
            /// `ok`, `warning` (from 80%) or `waiting`; a state the app doesn't know reads `ok`.
            var state = "ok"
            /// While waiting: `credits_used_up`, `limit_reached` or `no_plan`.
            var why: String? = nil
            /// How much is used, 0 to 100, for a bar; nil where nothing bounds it.
            var meterPct: Int? = nil
            let words: String
            var detail: String? = nil
            var warning: String? = nil
            /// Set only for someone who may raise the spend limit.
            var raise: Offer? = nil
            var buy: Buy? = nil
            /// Whether Plan & usage shows the Credits panel: false only with no plan and no run
            /// lately. A tafs cloud from before the flag doesn't say, and the panel shows.
            var creditsPanel = true
            enum CodingKeys: String, CodingKey {
                case state, why, meterPct = "meter_pct", words, detail, warning, raise, buy, creditsPanel = "credits_panel"
            }

            init(state: String = "ok", why: String? = nil, meterPct: Int? = nil, words: String, detail: String? = nil,
                 warning: String? = nil, raise: Offer? = nil, buy: Buy? = nil, creditsPanel: Bool = true) {
                self.state = state; self.why = why; self.meterPct = meterPct; self.words = words; self.detail = detail
                self.warning = warning; self.raise = raise; self.buy = buy; self.creditsPanel = creditsPanel
            }

            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                words = try c.decode(String.self, forKey: .words)
                state = (try? c.decodeIfPresent(String.self, forKey: .state)) ?? "ok"
                why = (try? c.decodeIfPresent(String.self, forKey: .why)) ?? nil
                meterPct = ((try? c.decodeIfPresent(Int.self, forKey: .meterPct)) ?? nil).map { min(max($0, 0), 100) }
                detail = Self.text(c, .detail)
                warning = Self.text(c, .warning)
                raise = (try? c.decodeIfPresent(Offer.self, forKey: .raise)) ?? nil
                buy = (try? c.decodeIfPresent(Buy.self, forKey: .buy)) ?? nil
                creditsPanel = ((try? c.decodeIfPresent(Bool.self, forKey: .creditsPanel)) ?? nil) ?? true
            }

            private static func text(_ c: KeyedDecodingContainer<CodingKeys>, _ k: CodingKeys) -> String? {
                guard let t = (try? c.decodeIfPresent(String.self, forKey: k)) ?? nil, !t.isEmpty else { return nil }
                return t
            }

            /// Waiting: no new run starts until the balance changes.
            var waiting: Bool { state == "waiting" }
        }
        let balance: Line
        /// Settings' Plan card, in `planTone`'s colour.
        var planLine: String? = nil
        /// `ok`, `warning` or `waiting`.
        var planTone = "ok"
        /// Home's one line about the plan; nil when the plan doesn't need the person.
        var homeLine: String? = nil
        enum CodingKeys: String, CodingKey { case balance, planLine = "plan_line", planTone = "plan_tone", homeLine = "home_line" }

        init(balance: Line, planLine: String? = nil, planTone: String = "ok", homeLine: String? = nil) {
            self.balance = balance; self.planLine = planLine; self.planTone = planTone; self.homeLine = homeLine
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            balance = try c.decode(Line.self, forKey: .balance)
            planLine = ((try? c.decodeIfPresent(String.self, forKey: .planLine)) ?? nil).flatMap { $0.isEmpty ? nil : $0 }
            planTone = ((try? c.decodeIfPresent(String.self, forKey: .planTone)) ?? nil) ?? "ok"
            homeLine = ((try? c.decodeIfPresent(String.self, forKey: .homeLine)) ?? nil).flatMap { $0.isEmpty ? nil : $0 }
        }
    }

    /// The balance now; nil from a tafs cloud from before it (404), which shows none.
    func balance() async throws -> Balance? {
        do {
            return try await send("GET", "/v1/usage/balance")
        } catch let e as CloudError where e.status == 404 { return nil }
    }

    /// The credits the account's tafs used in a period, read only (docs/accounts.md): in all,
    /// by taf, and what wasn't counted and why. Every line is tafs cloud's `words`, shown as
    /// they are: the app derives nothing but the order.
    struct Credits: Decodable, Equatable {
        struct Period: Decodable, Equatable {
            let start: Date
            let end: Date
            var current = true
            init(start: Date, end: Date, current: Bool = true) { self.start = start; self.end = end; self.current = current }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                start = try c.decode(Date.self, forKey: .start)
                end = try c.decode(Date.self, forKey: .end)
                current = (try? c.decodeIfPresent(Bool.self, forKey: .current)) ?? true
            }
            enum CodingKeys: String, CodingKey { case start, end, current }
        }
        /// One taf's part of the period. Only tafs that used credits are listed, most first; one
        /// row with no `taf` is the tafs removed since, which doesn't open.
        struct Taf: Decodable, Equatable, Identifiable {
            var taf: String?
            let credits: Int
            let runs: Int
            let words: String
            var id: String { taf ?? "removed" }
        }
        /// Coach's runs past its fair use: their own row.
        struct Coach: Decodable, Equatable { let credits: Int; let runs: Int; let words: String }
        struct NotCounted: Decodable, Equatable {
            struct Line: Decodable, Equatable { let why: String; let runs: Int; let words: String }
            var runs = 0
            var words = ""
            var lines: [Line] = []
            init(runs: Int = 0, words: String = "", lines: [Line] = []) { self.runs = runs; self.words = words; self.lines = lines }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                runs = (try? c.decodeIfPresent(Int.self, forKey: .runs)) ?? 0
                words = (try? c.decodeIfPresent(String.self, forKey: .words)) ?? ""
                lines = ((try? c.decodeIfPresent([LenientItem<Line>].self, forKey: .lines)) ?? []).compactMap(\.value)
            }
            enum CodingKeys: String, CodingKey { case runs, words, lines }
        }
        let period: Period?
        let credits: Int
        var runs = 0
        let words: String
        var tafs: [Taf] = []
        /// Nil while Coach is within its fair use.
        var coach: Coach?
        var notCounted: NotCounted?
        var note: String?
        /// The credits export (docs/accounts.md › The export): sent only to someone it answers (`billing.manage`), with
        /// tafs cloud's words for it and for each period. Nil for anyone else, or from a tafs cloud without it.
        var export: Export?
        enum CodingKeys: String, CodingKey { case period, credits, runs, words, tafs, coach, notCounted = "not_counted", note, export }

        struct Export: Decodable, Equatable {
            struct Period: Decodable, Equatable {
                /// "current" or "previous": the only periods the export takes.
                let period: String
                let label: String
            }
            let label: String
            let periods: [Period]

            /// Only the periods the export route answers, and none with no words: anything else is left out.
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                label = try c.decode(String.self, forKey: .label)
                periods = ((try? c.decode([LenientItem<Period>].self, forKey: .periods)) ?? []).compactMap(\.value)
                    .filter { ["current", "previous"].contains($0.period) && !$0.label.isEmpty }
            }
            init(label: String, periods: [Period]) { self.label = label; self.periods = periods }
            enum CodingKeys: String, CodingKey { case label, periods }
        }

        init(period: Period?, credits: Int, runs: Int = 0, words: String, tafs: [Taf] = [], coach: Coach? = nil, notCounted: NotCounted? = nil, note: String? = nil) {
            self.period = period; self.credits = credits; self.runs = runs; self.words = words; self.tafs = tafs; self.coach = coach
            self.notCounted = notCounted; self.note = note
        }
        /// A line the app can't read is left out, not the read.
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            period = try? c.decodeIfPresent(Period.self, forKey: .period)
            credits = try c.decode(Int.self, forKey: .credits)
            runs = (try? c.decodeIfPresent(Int.self, forKey: .runs)) ?? 0
            words = try c.decode(String.self, forKey: .words)
            tafs = ((try? c.decodeIfPresent([LenientItem<Taf>].self, forKey: .tafs)) ?? []).compactMap(\.value)
            coach = try? c.decodeIfPresent(Coach.self, forKey: .coach)
            notCounted = try? c.decodeIfPresent(NotCounted.self, forKey: .notCounted)
            note = (try? c.decodeIfPresent(String.self, forKey: .note)).flatMap { $0?.isEmpty == false ? $0 : nil }
            export = (try? c.decodeIfPresent(Export.self, forKey: .export)).flatMap { $0?.periods.isEmpty == false ? $0 : nil }
        }
    }

    /// One taf's credits in a period, with its runs (`items`), newest first, 50 a page; `next`
    /// reads further back.
    struct TafCredits: Decodable, Equatable {
        struct Run: Decodable, Equatable, Identifiable {
            let run: String
            /// When the run ended.
            let at: Date
            let credits: Int
            let counted: Bool
            /// Why it wasn't counted (`trial`, `failed`, `coach`); nil on a counted run.
            var why: String?
            let words: String
            /// Whether its row opens the run's request (`GET /v1/tafs/{id}/requests/{run}`):
            /// while kiff/agents keeps the run, never for a trial.
            var opens = false
            var id: String { run }
            init(run: String, at: Date, credits: Int, counted: Bool, why: String? = nil, words: String, opens: Bool = false) {
                self.run = run; self.at = at; self.credits = credits; self.counted = counted; self.why = why; self.words = words; self.opens = opens
            }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                run = try c.decode(String.self, forKey: .run)
                at = try c.decode(Date.self, forKey: .at)
                credits = try c.decode(Int.self, forKey: .credits)
                counted = try c.decode(Bool.self, forKey: .counted)
                why = try? c.decodeIfPresent(String.self, forKey: .why)
                words = try c.decode(String.self, forKey: .words)
                opens = (try? c.decodeIfPresent(Bool.self, forKey: .opens)) ?? false
            }
            enum CodingKeys: String, CodingKey { case run, at, credits, counted, why, words, opens }
        }
        let credits: Int
        var runs = 0
        let words: String
        var items: [Run] = []
        var next: String?

        init(credits: Int, runs: Int = 0, words: String, items: [Run] = [], next: String? = nil) {
            self.credits = credits; self.runs = runs; self.words = words; self.items = items; self.next = next
        }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            credits = try c.decode(Int.self, forKey: .credits)
            runs = (try? c.decodeIfPresent(Int.self, forKey: .runs)) ?? 0
            words = try c.decode(String.self, forKey: .words)
            items = ((try? c.decodeIfPresent([LenientItem<Run>].self, forKey: .items)) ?? []).compactMap(\.value)
            next = (try? c.decodeIfPresent(String.self, forKey: .next)).flatMap { $0?.isEmpty == false ? $0 : nil }
        }
        enum CodingKeys: String, CodingKey { case credits, runs, words, items, next }
    }

    /// Decodes one element of a list, leaving out one it can't read.
    struct LenientItem<T: Decodable>: Decodable {
        let value: T?
        init(from decoder: Decoder) throws { value = try? T(from: decoder) }
    }

    /// The period's credits; nil from a tafs cloud without the read (404), which shows nothing.
    func credits(previous: Bool = false) async throws -> Credits? {
        do {
            return try await send("GET", "/v1/usage/credits" + (previous ? "?period=previous" : ""))
        } catch let e as CloudError where e.status == 404 { return nil }
    }

    /// The period's credits as a spreadsheet file (`GET /v1/usage/credits.csv`), for whoever manages billing.
    func creditsCSV(period: String) async throws -> Data {
        guard period == "current" || period == "previous" else { throw CloudError(status: 400, message: Words.Error.badPath) }
        return try await sendData("GET", "/v1/usage/credits.csv?period=\(period)", body: Optional<[String: String]>.none)
    }

    /// One taf's credits and runs in the period; nil from a tafs cloud without the read.
    func credits(taf: String, previous: Bool = false, after: String? = nil) async throws -> TafCredits? {
        var query: [String] = []
        if previous { query.append("period=previous") }
        if let after, let escaped = after.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed.subtracting(CharacterSet(charactersIn: "&=+"))) {
            query.append("after=\(escaped)")
        }
        let id = taf.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(CharacterSet(charactersIn: "/"))) ?? taf
        do {
            return try await send("GET", "/v1/usage/credits/tafs/\(id)" + (query.isEmpty ? "" : "?" + query.joined(separator: "&")))
        } catch let e as CloudError where e.status == 404 { return nil }
    }

    /// The account's tafs, and the removals still to finish.
    func listing() async throws -> (tafs: [CloudTaf], removing: [PendingRemoval]) {
        struct Response: Decodable { let tafs: [CloudTaf]; let removing: [PendingRemoval]? }
        let r: Response = try await send("GET", "/v1/tafs")
        return (r.tafs, r.removing ?? [])
    }

    /// What removing a taf did: each step, "schedule", "history", "memory", "key" and "name",
    /// is in `removed` or `failed`. A second remove finishes what the first left.
    struct Removal: Decodable, Equatable {
        let done: Bool
        let removed: [String]
        let failed: [String]
    }

    /// Removes the taf for good: stops it, deletes its runs, chats and memory and its key,
    /// and frees its name. Its Cards are KIFF's: the phone revokes them first.
    func remove(_ id: String, signature: String? = nil) async throws -> Removal {
        try await send("DELETE", tafPath(id), headers: signature.map { ["KIFF-Device-Signature": $0] } ?? [:])
    }

    /// What removing a taf takes with it, for the confirmation before Face ID
    /// (`GET /v1/tafs/{id}/removal`, which ends nothing): tafs cloud's words, ready to draw
    /// ("Qonto goes with it. Stripe stays: Chargebacks uses it."), or none when it could read nothing.
    struct RemovalPreview: Decodable, Equatable {
        var words: String?
        private enum CodingKeys: String, CodingKey { case words }
        init(words: String? = nil) { self.words = words }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            let said = ((try? c.decodeIfPresent(String.self, forKey: .words)) ?? nil)?.trimmingCharacters(in: .whitespacesAndNewlines)
            words = said?.isEmpty == false ? said : nil
        }
    }

    func removalPreview(_ id: String) async throws -> RemovalPreview {
        try await send("GET", tafPath(id) + "/removal")
    }

    /// A taf's path, as a request to it is sent and as the approval key signs it.
    func tafPath(_ id: String) -> String { "/v1/tafs/\(escaped(id))" }

    /// Where a taf being set up is discarded (`POST`, signed as a removal is).
    func discardPath(_ agent: String) -> String { "/v1/home/setting-up/\(escaped(agent))/discard" }

    /// Drops a taf being set up, for the person whose setup it was: tafs cloud cancels its Coach
    /// run and forgets the name it kept. The phone revoked its Cards first.
    func discardSettingUp(_ agent: String, signature: String) async throws {
        struct Answer: Decodable { let discarded: Bool? }
        // The empty body the signature covers: nothing is sent with it.
        let _: Answer = try await send("POST", discardPath(agent), headers: ["KIFF-Device-Signature": signature])
    }

    /// What Run now did: the run's session, or none when the taf's check started no run, with
    /// tafs cloud's words for why (nothing new since the last run), in the person's language.
    struct RunNow: Equatable {
        let session: String?
        let words: String?
    }

    /// Runs the taf now, by firing its schedule. A taf that checks first and finds nothing new
    /// starts no run, which is no failure: the answer has no session, and tafs cloud's words
    /// say why (docs/api.md). An older tafs cloud's bare `null` carries none.
    func runNow(_ id: String) async throws -> RunNow {
        struct Response: Decodable { let session: String?; let words: String? }
        let r: Response = try await send("POST", "/v1/tafs/\(escaped(id))/run", body: [String: String]())
        // The words are tafs cloud's, as they are; the app writes none of its own.
        let words = r.session == nil ? r.words.flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 } : nil
        return RunNow(session: r.session, words: words)
    }

    func setPaused(_ id: String, _ paused: Bool) async throws -> CloudTaf {
        struct Response: Decodable { let taf: CloudTaf }
        let r: Response = try await send("POST", "/v1/tafs/\(escaped(id))/\(paused ? "pause" : "resume")", body: [String: String]())
        return r.taf
    }

    // MARK: Halt

    /// A halt of one taf or of the whole account, as tafs cloud reads
    /// it from kiff/agents and KIFF: halted only once all three hold it.
    struct Halt: Decodable, Equatable {
        enum State: String, Decodable { case running, halting, halted }
        let state: State
        let haltedAt: Date?
        /// Who holds it: kiff/agents (no run starts), KIFF's gateway (it refuses the calls),
        /// planque (it sends nothing to the vendor).
        let runtime: Bool
        let kiff: Bool
        let planque: Bool
        /// Halted because the whole account is, not on its own.
        let account: Bool
        /// How many runs this halt stopped.
        let stopped: Int?
        /// Halt all's ⓘ sheet, in tafs cloud's words (`GET /v1/halt` `sheet`, beside `halt`); none in a language without its words.
        var sheet: SwitchSheet? = nil
        /// Resume's line on what runs first once it's resumed, in tafs cloud's words (`GET /v1/halt` `held_line`, beside
        /// `halt`), only when something waits; never the app's own.
        var heldLine: String? = nil

        enum CodingKeys: String, CodingKey {
            case state, runtime, kiff, planque, account, stopped, sheet
            case haltedAt = "halted_at"
        }

        static let running = Halt(state: .running, haltedAt: nil, runtime: false, kiff: false, planque: false, account: false, stopped: nil)
    }

    /// `GET /v1/halt` serves Halt all's sheet and Resume's line beside `halt`, not in it: read apart, so a sheet that isn't
    /// whole, or a line of another shape, never stops the halt being read.
    private struct HaltResponse: Decodable {
        let halt: Halt
        enum CodingKeys: String, CodingKey { case halt, sheet, heldLine = "held_line" }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            var h = try c.decode(Halt.self, forKey: .halt)
            if h.sheet == nil { h.sheet = c.switchSheet(forKey: .sheet) }
            let line = ((try? c.decodeIfPresent(String.self, forKey: .heldLine)) ?? nil)?.trimmingCharacters(in: .whitespacesAndNewlines)
            h.heldLine = (line?.isEmpty ?? true) ? nil : line
            halt = h
        }
    }

    /// The halt as `GET /v1/halt` answers it, for a test: the same reading the app makes.
    static func haltAnswer(_ data: Data) throws -> Halt { try KIFFClient.decoder.decode(HaltResponse.self, from: data).halt }

    private func haltPath(_ id: String?) -> String {
        id.map { "/v1/tafs/\(escaped($0))/halt" } ?? "/v1/halt"
    }

    /// Halts the taf, or with none every taf of the account, in kiff/agents and KIFF at once.
    func halt(_ id: String?) async throws -> Halt {
        let r: HaltResponse = try await send("POST", haltPath(id), body: [String: String]())
        return r.halt
    }

    /// What deleting the account in tafs cloud did (kiff/tafs#185): done, or the step that
    /// failed, which asking again goes on from.
    struct AccountDeletion: Decodable {
        let done: Bool
        let failed: String?
    }

    /// Erases every taf, and what tafs cloud and kiff/agents keep for the account
    /// (kiff/tafs#185). Only someone who may delete the account can.
    func deleteAccount() async throws -> AccountDeletion {
        try await send("POST", "/v1/account/delete", body: [String: String]())
    }

    func halted(_ id: String?) async throws -> Halt {
        let r: HaltResponse = try await send("GET", haltPath(id))
        return r.halt
    }

    /// Lets kiff/agents run it again, once KIFF has resumed it: the phone resumes it in KIFF
    /// first, signed with Face ID (`KIFFClient.resume`), and tafs cloud checks that.
    func releaseHalt(_ id: String?) async throws -> Halt {
        let r: HaltResponse = try await send("DELETE", haltPath(id))
        return r.halt
    }

    func runs(_ id: String) async throws -> [Run] {
        struct Response: Decodable { let runs: [Run] }
        let r: Response = try await send("GET", "/v1/tafs/\(escaped(id))/runs")
        return r.runs
    }

    func report(_ id: String, session: String) async throws -> Report {
        struct Response: Decodable { let report: Report }
        let r: Response = try await send("GET", "/v1/tafs/\(escaped(id))/runs/\(escaped(session))")
        return r.report
    }

    // MARK: Chat

    /// One line of a taf's thread: the owner's messages and the taf's replies and reports.
    struct ChatMessage: Decodable, Equatable, Identifiable {
        /// Who wrote it, as the app draws it: the person's typed words (`owner`), the taf's (`taf`), and a call's turns
        /// (`contracts/voice-call-turns.json`, `spoken: true`): the person's words said in a call (`said`, from `owner`) and
        /// the voice's (`voice`). A call's turns are their own senders, so nothing that reads the person's last typed message
        /// or the taf's answer ever takes one for them.
        enum From: String, Decodable, CaseIterable { case owner, taf, said, voice }
        /// The senders tafs cloud names (`said` is the app's own, for an `owner` turn marked spoken).
        static let sent: Set<String> = ["owner", "taf", "voice"]

        /// A thread's messages as the app draws them: one from a sender it doesn't draw (one tafs cloud adds later) is left
        /// out, never a failed read. Any other message that doesn't read still fails the read.
        struct Drawn: Decodable {
            let list: [ChatMessage]
            private struct Sender: Decodable { let from: String }
            private struct Skipped: Decodable {}
            init(from decoder: Decoder) throws {
                var c = try decoder.unkeyedContainer()
                var out: [ChatMessage] = []
                while !c.isAtEnd {
                    let sender = try? c.superDecoder()
                    guard let sender else { break }
                    let from = (try? Sender(from: sender))?.from
                    if let from, !ChatMessage.sent.contains(from) { continue }
                    out.append(try ChatMessage(from: sender))
                }
                list = out
            }
        }
        enum Kind: String, Decodable { case kickoff, message }
        /// A taf's (or Setup's) message is the same message while its text grows: tafs cloud
        /// writes a turn's words as one message, so a reload can bring more of it. Keyed by its
        /// words, it would show as a new message and be revealed again from nothing, its cards
        /// held back meanwhile (kiff/tafs#138, item 48). An owner's message is tafs cloud's id
        /// for it where there is one, so two with the same words at the same moment stay two;
        /// else (a steer, an older tafs cloud) its words are in its id.
        var id: String {
            if from == .taf { return "\(session)|\(at.timeIntervalSince1970)|taf|\(kind.rawValue)" }
            if let serverID { return "\(session)|owner|\(serverID)" }
            return "\(session)|\(at.timeIntervalSince1970)|\(from.rawValue)|\(text.hashValue)|\(attachments.map(\.id).joined(separator: ","))"
        }
        let at: Date
        let from: From
        let kind: Kind
        let text: String
        let session: String
        /// It came through one of the taf's doors, or answers one that did.
        var door: DoorMark? = nil
        /// What the taf did before writing it (kiff/tafs#285): how long it worked, and the
        /// tools it called. Nil for a message written without calling any.
        var work: Work? = nil
        /// The files the person attached to their message (kiff/tafs#209).
        var attachments: [AttachmentRef] = []
        /// tafs cloud's id for it: from the thread, or, on one being sent, the id its send
        /// answered (a run's first owner message is `<run>.in`). None from an older tafs cloud,
        /// and on a message that steers a run at work.
        var serverID: String? = nil
        /// The card this owner's message answered, by id: they wrote while it waited, and
        /// their words were its answer.
        var answers: String? = nil
        /// On a job run's report: where its result went, in tafs cloud's words ("Sent to Google
        /// Sheets · Refunds 2026"). Drawn as written, above the taf's words. None where tafs
        /// cloud sends none, or a blank one.
        var delivered: String? = nil
        /// On a run's last message: what the run did, counted from the record, in tafs cloud's
        /// words ("From the record: 5 done · 1 refused"). Drawn as written, under the taf's
        /// words. The phone counts nothing: none where tafs cloud sends none, or a blank one.
        var counted: String? = nil
        /// A connection its work asked for that the connection server refused, not connected
        /// since (docs/chat.md): tafs cloud's lines, drawn under the taf's words, never folded.
        var refused: Refused? = nil
        /// A taf's message from a run that read the page in front, from the Chrome extension (`page_turn`): a link in it may
        /// have come from that page, so the app shows its whole address and asks before opening it (`PageLinkGuard`). Never
        /// on an owner's message; false from an older tafs cloud.
        var pageTurn = false

        init(at: Date, from: From, kind: Kind = .message, text: String, session: String, door: DoorMark? = nil, work: Work? = nil,
             attachments: [AttachmentRef] = [], serverID: String? = nil, answers: String? = nil, delivered: String? = nil, counted: String? = nil,
             refused: Refused? = nil, pageTurn: Bool = false) {
            self.at = at; self.from = from; self.kind = kind; self.text = text; self.session = session; self.door = door; self.work = work
            self.pageTurn = from == .taf && pageTurn
            self.attachments = attachments; self.serverID = serverID; self.answers = answers
            self.delivered = Self.line(delivered); self.counted = Self.line(counted)
            self.refused = refused.flatMap { $0.lines.isEmpty ? nil : $0 }
        }

        /// A refused connection's lines, each tafs cloud's words: the step's ("Coach couldn't
        /// connect Shippo yet"), the server's reason ("Why: …"), and what to do next.
        struct Refused: Decodable, Equatable {
            var words: String
            var why: String? = nil
            var next: String
            init(words: String, why: String? = nil, next: String) {
                self.words = words; self.why = ChatMessage.line(why); self.next = next
            }
            enum CodingKeys: String, CodingKey { case words, why, next }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                words = (try? c.decodeIfPresent(String.self, forKey: .words)) ?? ""
                why = ChatMessage.line(try? c.decodeIfPresent(String.self, forKey: .why))
                next = (try? c.decodeIfPresent(String.self, forKey: .next)) ?? ""
            }
            /// Its lines, in order, the blank ones left out.
            var lines: [String] { [words, why ?? "", next].compactMap { ChatMessage.line($0) } }
        }

        /// The refused connection the chat draws under a taf's words: none on an owner's message
        /// or a run's kickoff.
        var refusedLines: Refused? { from == .taf && kind != .kickoff ? refused : nil }

        /// One of tafs cloud's lines as the app draws it: as written, without the space around it;
        /// none for a blank one.
        static func line(_ words: String?) -> String? {
            guard let trimmed = words?.trimmingCharacters(in: .whitespacesAndNewlines), !trimmed.isEmpty else { return nil }
            return trimmed
        }

        /// tafs cloud's lines around a taf's words, as the chat draws them: where the run's result
        /// went above, what the run did under. An owner's message and a run's kickoff have none.
        var runLines: (above: String?, under: String?) {
            guard from == .taf, kind != .kickoff else { return (nil, nil) }
            return (delivered, counted)
        }

        enum CodingKeys: String, CodingKey {
            case at, from, kind, text, session, door, work, attachments, answers, delivered, counted, refused, spoken, serverID = "id"
            case pageTurn = "page_turn"
        }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            at = try c.decode(Date.self, forKey: .at)
            // A call's turn (`spoken: true`): the person's as `said`, the voice's as `voice`. Only `true` is spoken.
            let sender = try c.decode(String.self, forKey: .from)
            let spoken = ((try? c.decodeIfPresent(Bool.self, forKey: .spoken)) ?? nil) == true
            switch sender {
            case "owner": from = spoken ? .said : .owner
            case "taf": from = .taf
            case "voice": from = .voice
            default: throw DecodingError.dataCorruptedError(forKey: .from, in: c, debugDescription: "a sender the app doesn't draw")
            }
            kind = (try? c.decode(Kind.self, forKey: .kind)) ?? .message
            text = try c.decode(String.self, forKey: .text)
            session = try c.decode(String.self, forKey: .session)
            // A mark the app can't read leaves the message as a plain one.
            door = try? c.decodeIfPresent(DoorMark.self, forKey: .door)
            work = try? c.decodeIfPresent(Work.self, forKey: .work)
            attachments = (try? c.decodeIfPresent([AttachmentRef].self, forKey: .attachments)) ?? []
            serverID = try? c.decodeIfPresent(String.self, forKey: .serverID)
            answers = try? c.decodeIfPresent(String.self, forKey: .answers)
            // A line the app can't read as words leaves the message without it.
            delivered = Self.line(try? c.decodeIfPresent(String.self, forKey: .delivered))
            counted = Self.line(try? c.decodeIfPresent(String.self, forKey: .counted))
            refused = (try? c.decodeIfPresent(Refused.self, forKey: .refused)).flatMap { $0.lines.isEmpty ? nil : $0 }
            // Only `true` asks first; anything else, or none, is a plain message. Never on the owner's own words.
            pageTurn = from == .taf && ((try? c.decodeIfPresent(Bool.self, forKey: .pageTurn)) ?? nil) == true
        }
    }

    // MARK: Attachments (kiff/tafs#209)

    /// A file the person attached to a message, as the thread names it: never its bytes.
    struct AttachmentRef: Codable, Equatable, Hashable, Identifiable {
        let id: String
        /// How the model reads it: "image", "pdf", "text", "word" or "excel".
        let kind: String
        let mediaType: String
        let name: String
        let size: Int
        enum CodingKeys: String, CodingKey { case id, kind, name, size, mediaType = "media_type" }
    }

    /// Where a file's bytes go: a PUT to `url` with `headers`, sent as given, straight to
    /// storage, never through tafs cloud. It works for a few minutes.
    struct Upload: Decodable, Equatable {
        let url: URL
        let method: String
        let headers: [String: String]
    }

    /// Declares a file the person will attach to a message in their chat with the taf (or
    /// Coach): tafs cloud answers where to upload it. A file over its limit is refused here,
    /// before any upload, and the refusal says which limit.
    func attach(_ id: String, mediaType: String, name: String, size: Int, sha256: String) async throws -> (AttachmentRef, Upload) {
        struct Body: Encodable {
            let mediaType: String, name: String, size: Int, sha256: String
            enum CodingKeys: String, CodingKey { case name, size, sha256, mediaType = "media_type" }
        }
        struct Response: Decodable { let attachment: AttachmentRef; let upload: Upload }
        let r: Response = try await send("POST", "/v1/tafs/\(escaped(id))/attachments", body: Body(mediaType: mediaType, name: name, size: size, sha256: sha256))
        return (r.attachment, r.upload)
    }

    /// Uploads a file's bytes where `attach` said: no KIFF session goes with them.
    func upload(_ data: Data, to upload: Upload) async throws {
        var request = URLRequest(url: upload.url)
        request.httpMethod = upload.method
        request.timeoutInterval = 120
        for (name, value) in upload.headers { request.setValue(value, forHTTPHeaderField: name) }
        let (_, response) = try await session.upload(for: request, from: data)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            throw CloudError(status: status, message: Words.Error.fileNotUploaded)
        }
    }

    /// A person's file is read through a session with no disk cache (`URLSession.noStore`): the only copy on the phone is
    /// the one the app writes, which goes on sign-out (docs/data.md). A test's own session is used as it is.
    var bytesSession: URLSession { session === URLSession.shared ? .noStore : session }

    /// A file the person attached, downloaded: only their own; another's is a 404.
    func attachment(_ id: String, file: String) async throws -> Data {
        struct Response: Decodable { let url: URL }
        let r: Response = try await send("GET", "/v1/tafs/\(escaped(id))/attachments/\(escaped(file))")
        let (data, response) = try await bytesSession.data(from: r.url)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else { throw CloudError(status: status, message: Words.Chat.File.couldNotOpen) }
        return data
    }

    /// How long a taf worked on a message, and the tools it called, in order, by name.
    struct Work: Decodable, Equatable {
        struct Step: Decodable, Equatable {
            let tool: String
            var error = false
            /// Refused back unmade, an act sent beside a read: not a failure.
            var notMade = false
            /// tafs cloud's words for the step, as the live one's; nil from a tafs cloud that doesn't send them.
            var words: String? = nil
            /// Why a step failed or wasn't made, in tafs cloud's words (`attachWhys`): a trial's step its Card would ask
            /// about says so here ("would ask you first"), as Android and the Mac draw it. Nil when none was sent.
            var why: String? = nil
            init(tool: String, error: Bool = false, notMade: Bool = false, words: String? = nil, why: String? = nil) {
                self.tool = tool; self.error = error; self.notMade = notMade; self.words = words; self.why = why
            }
            enum CodingKeys: String, CodingKey { case tool, error, notMade = "not_made", words, why }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                tool = try c.decode(String.self, forKey: .tool)
                words = (try? c.decodeIfPresent(String.self, forKey: .words)) ?? nil
                error = (try? c.decodeIfPresent(Bool.self, forKey: .error)) ?? false
                notMade = (try? c.decodeIfPresent(Bool.self, forKey: .notMade)) ?? false
                why = ((try? c.decodeIfPresent(String.self, forKey: .why)) ?? nil).flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 }
            }
        }
        let ms: Int
        let steps: [Step]
    }

    /// A door's message or its answer (docs/doors.md): which door, who wrote and the
    /// email's subject; on the answer, whether it went back.
    struct DoorMark: Decodable, Equatable {
        let app: String
        var from: String? = nil
        var subject: String? = nil
        /// "sent", "not_sent" or "pending"; nil on the message itself.
        var reply: String? = nil
        var why: String? = nil
    }

    /// The taf's thread, oldest first.
    /// A taf's thread, oldest first, and the session it's at work in now, if any.
    struct Thread: Equatable {
        let messages: [ChatMessage]
        let working: String?
        /// The run at work in `working`.
        var workingRun: String? = nil
        /// What the owner wrote to the latest run that it hasn't read, as kiff/agents says.
        var steering: Steering? = nil
        /// The latest run stopped without finishing (`cost_cap`, `turn_cap`, `max_token` or
        /// `refused`), with no words for it: the app says why.
        var capped: Capped? = nil
        /// The taf's `ask_coach` cards, the settings it hands to Coach (kiff/tafs#476, gap 15):
        /// the only cards of a taf's own thread the app draws.
        var askCoach: [AskCoachCard] = []
        /// The loop cards a run waits on in the taf's own chat ("Still reading": Read on / Stop here), in tafs cloud's words.
        var loopCards: [LoopCard] = []
        /// The taf's own questions (`ask_owner`, docs/chat.md › A taf's question), each where its run waits.
        var questions: [TafQuestionCard] = []
        /// The latest run ended without an answer (`ai_unavailable`, or an uncoded `ERROR`): tafs
        /// cloud's words for it, drawn as the chat's last line. As Android's `Thread.failed`.
        var failed: RunFailed? = nil
        /// What runs no person's chat started found (`results`), one item per run, replaced in place by its id as the run
        /// goes on: each a card in the taf's chat. One the app can't read is left out, never the thread with it.
        var results: [RunResult] = []
        /// Whether Talk can be drawn on this taf's chat, as tafs cloud says (`voice.available`, docs/voice.md): false for a
        /// taf a call can't start on (voice off, Coach, no agent, not shared to use). Nil from a tafs cloud from before it.
        var voiceAvailable: Bool? = nil
        /// The taf's running list (`handling`, `more`), only while its block's switch is on: nil draws nothing.
        var handling: Handling? = nil
        /// How the latest run ended when it finished with no answer while a call wasn't sent or its outcome isn't known
        /// (`ended: {run, words}`, docs/chat.md): tafs cloud's words, the chat's last line. Nil from a tafs cloud of before it.
        var ended: RunEnded? = nil
        /// The chat's one line for the running list (`handling_count`, docs/chat.md › The full page): tafs cloud's count and
        /// its line written whole. Nil from a tafs cloud of before it, which still sends the block (`handling`).
        var handlingCount: HandlingCount? = nil
    }

    /// A run that finished with no answer of its own while a call wasn't sent or its outcome isn't known, in tafs cloud's
    /// words: the line Activity gives the same run ("Ended at 11:23 · 1 action's outcome isn't known").
    struct RunEnded: Equatable {
        let run: String
        let words: String

        /// `ended` as the thread sends it: `{run, words}`. One without a run or words, or of another shape, is none.
        struct Lenient: Decodable {
            let ended: RunEnded?
            init(from decoder: Decoder) throws {
                struct Wire: Decodable { let run: String?; let words: String? }
                let w = try? Wire(from: decoder)
                guard let run = Handling.shown(w?.run), let words = Handling.shown(w?.words) else { ended = nil; return }
                ended = RunEnded(run: run, words: words)
            }
        }
    }

    /// A run that ended without an answer, in tafs cloud's words (never the agent's).
    struct RunFailed: Equatable {
        let run: String
        let words: String
        /// Whether sending the person's message again is safe: tafs cloud reads it from what the run did (nothing that
        /// acted), never from its code. Absent or anything but `true` is no Try again.
        var retry = false
        /// The Try again button's words, only with `retry`.
        var retryLabel: String? = nil

        /// `failed` as the thread sends it: `{run, code, words, retry, retry_label}`. One with no words, or of another
        /// shape, is no line, never the thread with it.
        struct Lenient: Decodable {
            let failed: RunFailed?
            init(from decoder: Decoder) throws {
                struct Wire: Decodable {
                    let run: String?
                    let words: String?
                    let retry: Bool?
                    let retryLabel: String?
                    enum CodingKeys: String, CodingKey { case run, words, retry, retryLabel = "retry_label" }
                }
                let w = try? Wire(from: decoder)
                let words = w?.words?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                let retry = w?.retry == true
                let label = w?.retryLabel?.trimmingCharacters(in: .whitespacesAndNewlines)
                failed = words.isEmpty ? nil : RunFailed(run: w?.run ?? "", words: words, retry: retry,
                                                         retryLabel: retry && label?.isEmpty == false ? label : nil)
            }
        }
    }

    /// A taf's card handing a setting to Coach (kiff/tafs#476, gap 15): the owner's request in
    /// the taf's words, which Ask Coach writes into Coach's box on that taf.
    struct AskCoachCard: Equatable, Identifiable {
        let id: String
        let at: Date
        let session: String
        let text: String

        /// One card of a thread's `components`: an `ask_coach` one with words, else nil. One the
        /// app can't read is nil too, never the thread with it.
        struct Lenient: Decodable {
            let card: AskCoachCard?
            init(from decoder: Decoder) throws {
                struct Component: Decodable { let type: String; let id: String; let text: String? }
                struct Shown: Decodable { let at: Date; let session: String?; let component: Component }
                guard let shown = try? Shown(from: decoder), shown.component.type == "ask_coach",
                      let text = shown.component.text, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { card = nil; return }
                card = AskCoachCard(id: shown.component.id, at: shown.at, session: shown.session ?? "", text: text)
            }
        }
    }

    /// The loop card (docs/chat.md): kiff/agents' `confirm` with id `tafs-loop-N` and `loop: {tool, pages}`, shown when a run
    /// read page after page of one list. Its title, line and two answers are tafs cloud's words ("Still reading", Read on /
    /// Stop here); the app keeps their values (`tafs_loop_continue`, `tafs_loop_summarise`) and sends the one tapped.
    struct LoopCard: Equatable, Identifiable {
        struct Option: Equatable { let label: String; let value: String }
        let id: String
        let at: Date
        let session: String
        let title: String
        let text: String
        let options: [Option]
        /// tafs cloud's words for how it was answered, once it was; nil while it waits.
        var answered: String?

        /// One card of a thread's `components`: a `confirm` that carries `loop`, with its words and at least one option, else
        /// nil. One the app can't read is nil too, never the thread with it.
        struct Lenient: Decodable {
            let card: LoopCard?
            init(from decoder: Decoder) throws {
                struct Opt: Decodable { let label: String?; let value: String? }
                struct Loop: Decodable {}
                struct Component: Decodable { let type: String; let id: String; let loop: Loop?; let title: String?; let text: String?; let options: [Opt]? }
                struct Answer: Decodable { let state: String?; let words: String? }
                struct Shown: Decodable { let at: Date; let session: String?; let component: Component; let answer: Answer? }
                guard let shown = try? Shown(from: decoder), shown.component.type == "confirm", shown.component.loop != nil,
                      shown.component.id.hasPrefix("tafs-loop-") else { card = nil; return }
                let options = (shown.component.options ?? []).compactMap { o -> Option? in
                    guard let label = o.label?.trimmingCharacters(in: .whitespacesAndNewlines), !KIFFMapping.showsNothing(label),
                          let value = o.value, !value.isEmpty else { return nil }
                    return Option(label: label, value: value)
                }
                guard !options.isEmpty else { card = nil; return }
                let answered = shown.answer.map { a in (a.words ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }
                card = LoopCard(id: shown.component.id, at: shown.at, session: shown.session ?? "",
                                title: shown.component.title ?? "", text: shown.component.text ?? "", options: options,
                                answered: answered)
            }
        }
    }

    /// One of a thread's `components`, read as each card the app draws in a taf's chat.
    struct ThreadCard: Decodable {
        let askCoach: AskCoachCard?
        let loop: LoopCard?
        /// A taf's question: a card the app keeps from the thread by its type, `ask_owner` (else it would never draw).
        let question: TafQuestionCard?
        init(from decoder: Decoder) throws {
            askCoach = (try? AskCoachCard.Lenient(from: decoder))?.card
            loop = (try? LoopCard.Lenient(from: decoder))?.card
            question = (try? TafQuestionCard.Lenient(from: decoder))?.card
        }
    }

    /// A run that stopped at its cost or turn cap, as tafs cloud reports it.
    struct Capped: Decodable, Equatable {
        let run: String
        let stop: String
    }

    /// What the owner wrote to a run that it hasn't read (kiff/agents#102): while the run
    /// goes, it reads them at its next step; once it's over, they were never read.
    struct Steering: Decodable, Equatable {
        struct Message: Decodable, Equatable {
            let text: String
            let at: Date
        }
        /// What a stopped run never read, with why, in the words the app shows as they are.
        struct NotSent: Decodable, Equatable {
            let text: String
            let at: Date
            let why: String
            var message: Message { Message(text: text, at: at) }
        }
        let run: String
        let status: String
        let untaken: [Message]
        /// What waits in this chat to go once the taf is done (docs/chat.md, `hold`).
        var held: Message?
        /// What a stopped run never read, and what was written for it by the stop.
        var notSent: [NotSent] = []

        init(run: String, status: String, untaken: [Message], held: Message? = nil, notSent: [NotSent] = []) {
            self.run = run; self.status = status; self.untaken = untaken; self.held = held; self.notSent = notSent
        }

        enum CodingKeys: String, CodingKey { case run, status, untaken, held, notSent = "not_sent" }
        private struct LenientNotSent: Decodable {
            let notSent: NotSent?
            init(from decoder: Decoder) throws { notSent = try? NotSent(from: decoder) }
        }
        /// A message the app can't read (its time) is left out, not the others.
        private struct LenientMessage: Decodable {
            let message: Message?
            init(from decoder: Decoder) throws { message = try? Message(from: decoder) }
        }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            run = try c.decode(String.self, forKey: .run)
            status = try c.decode(String.self, forKey: .status)
            untaken = try c.decode([LenientMessage].self, forKey: .untaken).compactMap(\.message)
            held = try? c.decodeIfPresent(Message.self, forKey: .held)
            notSent = (try? c.decodeIfPresent([LenientNotSent].self, forKey: .notSent))?.compactMap(\.notSent) ?? []
        }

        /// The run is over: what it didn't read, it never will.
        var over: Bool { ["COMPLETED", "ERROR", "CANCELLED"].contains(status) }

        /// Something the owner wrote still waits on the run: one held to go next, or one unread while the run isn't over.
        /// Its answer comes later, so the chat goes on reading (as Windows' `ChatFollow`): the app's own copy of the message
        /// is gone by then (`SentMessages.merge`), so it can't be what keeps the chat read.
        var waits: Bool { held != nil || !untaken.isEmpty && !over }
    }

    /// A taf's chat, with a call's turns (`?spoken_turns=1`): this app draws them (`SpokenTurn`).
    func conversation(_ id: String) async throws -> Thread {
        try await thread("/v1/tafs/\(escaped(id))/conversation?spoken_turns=1")
    }

    /// A thread as tafs cloud reads it: the taf's, or a trial's (kiff/tafs#173).
    private func thread(_ path: String) async throws -> Thread {
        struct Working: Decodable { let session: String; let run: String? }
        /// One the app can't read is left out, never the thread with it.
        struct Lenient: Decodable {
            let steering: Steering?
            init(from decoder: Decoder) throws { steering = try? Steering(from: decoder) }
        }
        /// A cap the app can't read is left out too.
        struct LenientCap: Decodable {
            let capped: Capped?
            init(from decoder: Decoder) throws { capped = try? Capped(from: decoder) }
        }
        struct Response: Decodable {
            let messages: ChatMessage.Drawn; let working: Working?; let steering: Lenient?; let capped: LenientCap?
            /// Where the latest run stopped without finishing, any stop tafs cloud names (`turn_cap`,
            /// `cost_cap`, `max_token`, `refused`); `capped` carries the two caps alone, for older apps.
            var stopped: LenientCap? = nil
            var components: [ThreadCard]? = nil
            var failed: RunFailed.Lenient? = nil
            var results: [JSONValue]? = nil
            var voice: LenientVoice? = nil
            /// The running list, its own block: one that can't be read is none, never a failed chat.
            var handling: LenientHandling? = nil
            var more: Handling.Count? = nil
            var ended: RunEnded.Lenient? = nil
            var handling_count: LenientCount? = nil
        }
        /// `handling_count`, read as `HandlingCount.read` reads it: one of another shape is none.
        struct LenientCount: Decodable {
            let count: HandlingCount?
            init(from decoder: Decoder) throws {
                let value = try? JSONValue(from: decoder)
                let data = value.flatMap { try? JSONEncoder().encode(["handling_count": $0]) }
                count = data.flatMap(HandlingCount.read)
            }
        }
        struct LenientHandling: Decodable {
            let served: Handling.Served?
            init(from decoder: Decoder) throws { served = try? Handling.Served(from: decoder) }
        }
        /// `voice`: `{available: true}` or `{available: false, why}`. One sent but unreadable draws no Talk, as on Android;
        /// none sent (a tafs cloud from before it) leaves it to the account's answer.
        struct LenientVoice: Decodable {
            let available: Bool
            init(from decoder: Decoder) throws {
                struct Voice: Decodable { let available: Bool }
                available = (try? Voice(from: decoder))?.available ?? false
            }
        }
        let r: Response = try await send("GET", path)
        return Thread(messages: r.messages.list, working: r.working?.session, workingRun: r.working?.run, steering: r.steering?.steering,
                      capped: r.stopped?.capped ?? r.capped?.capped, askCoach: (r.components ?? []).compactMap(\.askCoach),
                      loopCards: (r.components ?? []).compactMap(\.loop), questions: (r.components ?? []).compactMap(\.question),
                      failed: r.failed?.failed,
                      results: RunResult.unique((r.results ?? []).compactMap(RunResult.read)), voiceAvailable: r.voice?.available,
                      handling: r.handling?.served.map { Handling(rows: $0.rows, more: r.more?.count ?? 0) },
                      ended: r.ended?.ended, handlingCount: r.handling_count?.count)
    }

    /// What tafs cloud did with a message written to the run at work.
    enum Steered: Equatable {
        /// The run took it: it reads it at its next step (a paused run, when it carries on).
        case taken(status: String)
        /// The run didn't take it, and tafs cloud kept it (docs/chat.md, `hold`): `sent`, the
        /// chat's run was over and it went at once as the person's next message; `held`, what
        /// waits in that chat now, to go once the taf is done. Both can come at once.
        case kept(sent: SentRun?, held: Steering.Message?)
    }

    struct SentRun: Decodable, Equatable { let run: String; let session: String }

    /// Writes to the run at work (kiff/tafs#64), once, with `hold`: what the run doesn't
    /// take, tafs cloud holds and sends once the taf is done, so the app never resends it.
    /// More than tafs cloud holds throws 409 `held_full`, with words to show as they are.
    /// `messageID`: the message's own id (`client_message_id`), so tafs cloud takes it once however
    /// often it's sent (docs/api.md, "One message, sent once").
    func steer(_ id: String, run: String, text: String, messageID: UUID? = nil) async throws -> Steered {
        struct Body: Encodable {
            let run: String; let text: String; let hold = true; let clientMessageID: String?
            enum CodingKeys: String, CodingKey { case run, text, hold, clientMessageID = "client_message_id" }
        }
        struct Response: Decodable { let status: String?; let sent: SentRun?; let held: Steering.Message? }
        let r: Response = try await send("POST", "/v1/tafs/\(escaped(id))/steer",
                                         body: Body(run: run, text: text, clientMessageID: Self.messageID(messageID)))
        if let status = r.status { return .taken(status: status) }
        return .kept(sent: r.sent, held: r.held)
    }

    /// The chat that asked for a held call or a step (`chat: {taf, session}`): this person's own chat with that taf, the
    /// one an approval made elsewhere goes back to. Coach's chat names `setup` as its taf.
    struct AskingChat: Decodable, Equatable {
        var taf = ""
        var session = ""
        init(taf: String, session: String) { self.taf = taf; self.session = session }
        enum CodingKeys: String, CodingKey { case taf, session }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            taf = ((try? c.decodeIfPresent(String.self, forKey: .taf)) ?? nil) ?? ""
            session = ((try? c.decodeIfPresent(String.self, forKey: .session)) ?? nil) ?? ""
        }
        /// Usable only with both.
        var usable: Bool { !taf.isEmpty && !session.isEmpty }
    }

    /// What going on answered: the run's status ("waiting" while KIFF still holds one of its calls), and the chat that
    /// asked, when it's this person's own.
    struct HeldContinued: Decodable, Equatable {
        var status = ""
        var chat: AskingChat?
        enum CodingKeys: String, CodingKey { case status, chat }
        init(status: String, chat: AskingChat? = nil) { self.status = status; self.chat = chat }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            status = ((try? c.decodeIfPresent(String.self, forKey: .status)) ?? nil) ?? ""
            chat = ((try? c.decodeIfPresent(AskingChat.self, forKey: .chat)) ?? nil).flatMap { $0.usable ? $0 : nil }
        }
    }

    /// The owner just answered one of the taf's held calls in KIFF (kiff/tafs#206): the
    /// run that paused on it goes on now, not when KIFF's alert reaches it. tafs cloud
    /// asks KIFF for the answer itself, so this only asks sooner. Returns the run's
    /// status, and the chat that asked.
    @discardableResult
    func continueHeld(_ id: String, exception: String) async throws -> HeldContinued {
        try await send("POST", "/v1/tafs/\(escaped(id))/holds/\(escaped(exception))/continue")
    }

    struct Sent: Decodable, Equatable {
        let session: String
        let newSession: Bool
        /// The message the send made, as the thread will name it: the app matches its send to
        /// the thread by its id, never by its words. None from an older tafs cloud.
        var message: SentMessage? = nil
        enum CodingKeys: String, CodingKey { case session, message, newSession = "new_session" }
    }

    struct SentMessage: Decodable, Equatable {
        let id: String
    }

    /// Which chat a message goes into (kiff/tafs#73): the live one, one the owner
    /// reopened, or a new one.
    struct ChatTarget: Equatable {
        var session: String?
        var newChat = false
        /// The app follows a new chat (docs/api.md, `POST /v1/tafs/{id}/messages`): a message to a
        /// Coach chat that already handed a taf over starts a new one, and the answer and the
        /// stream's `session` event say `new_session: true` with its session. Coach's sends say so.
        var newChatAfterHandover = false
        static let live = ChatTarget()
        static let new = ChatTarget(newChat: true)
    }

    /// The taf's question a typed line answers (`answers`), by its run and its card, as the thread served them: sent only on the
    /// plain route, with the person's words alone, where the last card above the input is that question still open. tafs cloud
    /// takes it to the run that asked, or to the live chat as any line where that run no longer waits on it.
    struct ChatAnswers: Encodable, Equatable {
        let run: String
        let card: String
    }

    /// A message as tafs cloud takes it: the live chat unless it names one or asks for a new one.
    private struct MessageBody: Encodable {
        let text: String
        let session: String?
        let newChat: Bool?
        let newChatAfterHandover: Bool?
        /// The files attached to it, by the ids their uploads gave (kiff/tafs#209).
        let attachments: [String]?
        /// The message's own id, the same on the stream and the plain send that takes its place.
        let clientMessageID: String?
        /// The open question it answers, where one stands above the input (`ChatAnswers`).
        let answers: ChatAnswers?
        enum CodingKeys: String, CodingKey {
            case text, session, attachments, newChat = "new_chat", newChatAfterHandover = "new_chat_after_handover"
            case clientMessageID = "client_message_id", answers
        }

        init(_ text: String, _ target: ChatTarget, files: [AttachmentRef] = [], messageID: UUID? = nil, answers: ChatAnswers? = nil) {
            self.text = text
            self.answers = files.isEmpty ? answers : nil
            clientMessageID = TafsCloud.messageID(messageID)
            session = target.session
            newChat = target.newChat ? true : nil
            newChatAfterHandover = target.newChatAfterHandover ? true : nil
            attachments = files.isEmpty ? nil : files.map(\.id)
        }
    }

    /// Opens a new conversation with the account's Setup on this taf (kiff/tafs#107): tafs
    /// cloud puts the taf's job, Card and latest calls in front of the owner's words.
    func improve(_ id: String, text: String) async throws -> Sent {
        try await send("POST", "/v1/tafs/\(escaped(id))/improve", body: ["text": text])
    }

    /// A card's answer, as tafs cloud takes it: the run that waited on it goes on.
    struct CardAnswered: Decodable, Equatable {
        let session: String
        let run: String
        let status: String
    }

    /// A card's answer as data: a string (a confirm's option value, an approval's or a
    /// sign-in's outcome), or a questions card's answer to each question.
    enum CardAnswerValue: Encodable, Equatable {
        case text(String)
        case questions([String: QuestionAnswer])

        struct QuestionAnswer: Codable, Equatable {
            var value: String?
            var values: [String]?
            var own: String?
        }

        func encode(to encoder: Encoder) throws {
            var c = encoder.singleValueContainer()
            switch self {
            case .text(let s): try c.encode(s)
            case .questions(let q): try c.encode(q)
            }
        }
    }

    /// The owner's answer to a card of theirs that waits for it, as data
    /// (`POST /v1/tafs/{id}/components/{component}/answer`): kiff/agents checks it against the
    /// card, and the run goes on with it. A 409 says the card doesn't wait any more.
    /// An Agree under a rules notice that served KIFF's rows names their digest (`rows_digest`), so tafs cloud agrees to
    /// exactly the rows drawn; 409 `rows_changed` or `rows_none` then says to read the notice again.
    /// `proof`: this device's signed read of its planque grants (`Planque-Device-Signature`), sent with an Agree over KIFF's
    /// rows, so tafs cloud rebuilds the rows it holds the digest to from the same grants the thread was drawn with.
    func answerCard(_ id: String, component: String, answer: CardAnswerValue, session: String?,
                    rowsDigest: String? = nil, proof: String? = nil) async throws -> CardAnswered {
        struct Body: Encodable {
            let answer: CardAnswerValue; let session: String?; let rowsDigest: String?
            enum CodingKeys: String, CodingKey { case answer, session, rowsDigest = "rows_digest" }
        }
        return try await send("POST", "/v1/tafs/\(escaped(id))/components/\(escaped(component))/answer",
                              body: Body(answer: answer, session: session, rowsDigest: rowsDigest),
                              headers: proof.map { ["Planque-Device-Signature": $0] } ?? [:])
    }

    /// tafs cloud's decision on an approval card (kiff/tafs#413). `outcome` is `answered` (Coach
    /// heard `answer` from tafs cloud; `note` is the card's line), `read_again` (the card is out of
    /// date: `note` says so; nothing was told) or `sign` (`ask`: the one message to sign and the
    /// call it goes into).
    struct ApprovalDecision: Decodable, Equatable {
        /// One message for the device's key, and the call it goes into: planque's approve body,
        /// or KIFF's draft to confirm.
        struct Ask: Decodable, Equatable {
            /// planque's approve, its body as tafs cloud built it. The phone sends it only when it's the body the
            /// phone builds from what the card showed (`AppModel.expectedApprovalMessage`).
            struct Planque: Decodable, Equatable {
                let grant: String
                let body: PlanqueClient.ApproveBody
                /// The body named a field beyond `digest` and `kiff_profile` (or, in `kiff_profile`, beyond its two
                /// digests). Decoding would drop it, so it's kept here, and such a body is refused, never signed.
                var extraFields = false

                init(grant: String, body: PlanqueClient.ApproveBody, extraFields: Bool = false) {
                    self.grant = grant; self.body = body; self.extraFields = extraFields
                }

                private enum CodingKeys: String, CodingKey { case grant, body }
                private struct AnyKey: CodingKey {
                    let stringValue: String
                    var intValue: Int? { nil }
                    init?(stringValue: String) { self.stringValue = stringValue }
                    init?(intValue: Int) { nil }
                }

                init(from decoder: Decoder) throws {
                    let c = try decoder.container(keyedBy: CodingKeys.self)
                    grant = try c.decode(String.self, forKey: .grant)
                    body = try c.decode(PlanqueClient.ApproveBody.self, forKey: .body)
                    let fields = try c.nestedContainer(keyedBy: AnyKey.self, forKey: .body)
                    var extra = !Set(fields.allKeys.map(\.stringValue)).isSubset(of: ["digest", "kiff_profile"])
                    if let key = AnyKey(stringValue: "kiff_profile"), fields.contains(key), (try? fields.decodeNil(forKey: key)) != true {
                        let profile = try fields.nestedContainer(keyedBy: AnyKey.self, forKey: key)
                        extra = extra || !Set(profile.allKeys.map(\.stringValue)).isSubset(of: ["profile_sha256", "words_sha256"])
                    }
                    extraFields = extra
                }
            }
            /// KIFF's draft to confirm, at exactly this version.
            struct KIFF: Decodable, Equatable { let draft: String; let version: String }
            let id: String
            /// `connect` or `cards`.
            let step: String
            /// The exact bytes the device's key signs, under Face ID.
            let message: String
            /// What the prompt says.
            let reason: String
            let planque: Planque?
            let kiff: KIFF?
            /// Which key the call takes, as tafs cloud hints it (kiff/tafs#494): `window`, the device key
            /// inside an open approval window, a tap; `critical`, the approval key behind Face ID. A
            /// hint: the service the call goes to decides. Read leniently: another shape is none.
            private let keyHint: LenientItem<String>?
            var key: String? { keyHint?.value }
            enum CodingKeys: String, CodingKey { case id, step, message, reason, planque, kiff, keyHint = "key" }
        }
        let outcome: String
        let answer: String?
        let note: String?
        let ask: Ask?
        let session: String?
        let run: String?
    }

    /// Approve tapped on an approval card: what the card showed, so tafs cloud compares it with
    /// what planque and KIFF hold now, and KIFF's words for the connection as this phone read them.
    struct ApprovalAskBody: Encodable, Equatable {
        struct Words: Encodable, Equatable {
            let profileSHA256: String
            let wordsSHA256: String
            enum CodingKeys: String, CodingKey { case profileSHA256 = "profile_sha256", wordsSHA256 = "words_sha256" }
        }
        /// planque's grant; none for a taf with no app, whose Approve names its draft alone and sends no `grant` key.
        let grant: String?
        var shownDigest: String? = nil
        var draft: String? = nil
        var shownDraft: String? = nil
        var words: Words? = nil
        var session: String? = nil
        /// The steps this phone can sign beyond connect and cards (`key_and_cards`, `tools_and_cards`): tafs cloud
        /// never answers an app a step it didn't say it can act on.
        var can: [String]? = nil
        enum CodingKeys: String, CodingKey { case grant, shownDigest = "shown_digest", draft, shownDraft = "shown_draft", words, session, can }
    }

    /// What came of the call made with the signature tafs cloud asked for: never an answer, only
    /// what happened, in tafs cloud's own terms.
    struct ApprovalReportBody: Encodable, Equatable {
        let result: String
        var status: String? = nil
        var why: String? = nil
        var session: String? = nil
    }

    /// Approve tapped (kiff/tafs#413): tafs cloud reads planque's grant as this phone (the signed
    /// read `proof`, forwarded) and KIFF's draft, and decides. See `ApprovalDecision`.
    func approval(_ id: String, component: String, body: ApprovalAskBody, proof: String?) async throws -> ApprovalDecision {
        try await send("POST", "/v1/tafs/\(escaped(id))/components/\(escaped(component))/approval", body: body,
                       headers: proof.map { ["Planque-Device-Signature": $0] } ?? [:])
    }

    /// What came of the call, signed as a setup call to KIFF (`kiff.request.v1` over this request,
    /// in `KIFF-Device-Signature`): KIFF tells tafs cloud this phone signed it, and planque or KIFF
    /// what holds. tafs cloud answers Coach, and says what it answered.
    func approvalReport(_ id: String, component: String, ask: String, body: ApprovalReportBody, proof: String?, tenant: String,
                        signedBy sign: (Data) throws -> String) async throws -> ApprovalDecision {
        let path = "/v1/tafs/\(escaped(id))/components/\(escaped(component))/approval/\(escaped(ask))"
        let payload = try JSONEncoder().encode(body)
        let signedAt = SigningTime.next()
        let signature = try sign(KIFFClient.requestMessage(tenant: tenant, method: "POST", uri: path, body: payload, signedAt: signedAt))
        var headers = ["KIFF-Device-Signature": "t=\(signedAt),v1=\(signature)"]
        if let proof { headers["Planque-Device-Signature"] = proof }
        return try KIFFClient.decoder.decode(ApprovalDecision.self, from: try await sendData("POST", path, body: KIFFClient.RawJSON(data: payload), headers: headers))
    }

    /// Version n's Card made ready for its yes, before it's drawn (`POST /v1/tafs/{id}/versions/{n}/ready`, docs/api.md):
    /// `together` when one signature takes the switch and this draft at this version.
    struct VersionReady: Decodable, Equatable {
        let together: Bool
        let draft: String?
        let version: String?
    }

    /// What a no to a version answers (`POST /v1/tafs/{id}/versions/{n}/decline`, contracts/version-declined.json): the versions
    /// it ended, newest first, and tafs cloud's word for it.
    struct VersionDeclined: Decodable, Equatable {
        let declined: [Int]
        let words: String?
    }

    /// Decline on a change's card: version n ends, with every older one that still waits with it; asked again, it answers the
    /// same. Nothing is signed: a no takes nothing a yes would.
    func declineVersion(_ id: String, version n: Int) async throws -> VersionDeclined {
        try await send("POST", "/v1/tafs/\(escaped(id))/versions/\(n)/decline", body: [String: String](), headers: [:])
    }

    func versionReady(_ id: String, version n: Int) async throws -> VersionReady {
        try await send("POST", "/v1/tafs/\(escaped(id))/versions/\(n)/ready", body: [String: String](), headers: [:])
    }

    /// The draft path as tafs cloud writes it for the confirm (`encodeURIComponent`): a hash over another spelling would
    /// refuse the yes.
    nonisolated static func confirmPath(_ draft: String) -> String {
        // encodeURIComponent's own: ASCII letters and digits, and these nine marks.
        var kept = CharacterSet(charactersIn: Unicode.Scalar(65)...Unicode.Scalar(90))
        kept.insert(charactersIn: Unicode.Scalar(97)...Unicode.Scalar(122))
        kept.insert(charactersIn: Unicode.Scalar(48)...Unicode.Scalar(57))
        kept.insert(charactersIn: "-_.!~*'()")
        return "/v1/me/agent-drafts/\(draft.addingPercentEncoding(withAllowedCharacters: kept) ?? draft)/confirm"
    }

    /// KIFF's confirm of the draft at `version`, to the byte as tafs cloud writes it (`confirmBody`): it counts only after the
    /// switch it was signed with (`after_with`).
    nonisolated static func confirmBody(version: String) -> Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = .withoutEscapingSlashes
        let quoted = (try? encoder.encode(version)).flatMap { String(data: $0, encoding: .utf8) } ?? "\"\""
        return Data("{\"version\":\(quoted),\"after_with\":true}".utf8)
    }

    /// A computer's ask for a switch, answered with its version's Card in one signature (`kiff.requests.v1`,
    /// docs/secure-connection.md): the switch as the computer asked it, and KIFF's confirm of `draft` at `version`. Each half
    /// names the other's hash; KIFF's half goes beside the switch (`KIFF-Confirm-Signature`), and tafs cloud writes the confirm
    /// itself from the draft as KIFF serves it.
    func answerAskTogether(path: String, body: Data, ask: String, tenant: String, draft: String, version: String,
                           signedBy sign: (Data) throws -> String) async throws {
        let signedAt = SigningTime.next()
        let own = RequestsTogether.hash(KIFFClient.requestMessage(tenant: tenant, method: "POST", uri: path, body: body, signedAt: signedAt))
        let card = RequestsTogether.hash(KIFFClient.requestMessage(tenant: tenant, method: "POST", uri: Self.confirmPath(draft),
                                                                   body: Self.confirmBody(version: version), signedAt: signedAt))
        let signature = try sign(RequestsTogether.message(tenant: tenant, signedAt: signedAt, own, card))
        let headers = ["KIFF-Device-Signature": RequestsTogether.header(signedAt: signedAt, signature: signature, with: card),
                       "KIFF-Confirm-Signature": RequestsTogether.header(signedAt: signedAt, signature: signature, with: own),
                       Asks.header: ask]
        _ = try await sendData("POST", path, body: KIFFClient.RawJSON(data: body), headers: headers)
    }

    /// Answers a computer's ask on one of tafs cloud's routes (`path`, from `Asks.act`: a version's switch, go-back or live,
    /// or a trial's install): the stored request sent by this phone, its `body` byte for byte as KIFF stored it, signed with
    /// the approval key over that exact body (`signedBy`, behind Face ID), and naming the `ask` (`Kiff-Ask`), which tafs cloud
    /// passes to KIFF when it checks the signature (design/add-this-mac.md), as Android's.
    func answerAsk(path: String, body: Data, ask: String, tenant: String, signedBy sign: (Data) throws -> String) async throws {
        let signedAt = SigningTime.next()
        let signature = try sign(KIFFClient.requestMessage(tenant: tenant, method: "POST", uri: path, body: body, signedAt: signedAt))
        let headers = ["KIFF-Device-Signature": "t=\(signedAt),v1=\(signature)", Asks.header: ask]
        _ = try await sendData("POST", path, body: KIFFClient.RawJSON(data: body), headers: headers)
    }

    /// Sends the owner's message: into the taf's current run, or a new one.
    /// `messageID`: the message's own id, as on its stream, so a message sent again is acted on once.
    /// `answers`: the open question the line answers, sent here alone, never on the stream (`ChatAnswers`).
    func sendMessage(_ id: String, text: String, to target: ChatTarget = .live, files: [AttachmentRef] = [],
                     messageID: UUID? = nil, answers: ChatAnswers? = nil) async throws -> Sent {
        try await send("POST", "/v1/tafs/\(escaped(id))/messages", body: MessageBody(text, target, files: files, messageID: messageID, answers: answers))
    }

    /// 409: this message's id (`client_message_id`) was already used for another message.
    nonisolated static let dedupKeyConflict = "dedup_key_conflict"

    /// The id a message keeps for Retry after `error` (docs/chat.md, "Message ids"): its own when nothing
    /// answered or tafs cloud couldn't take it (a dropped connection, a timeout, a 5xx), so a send that did
    /// land is acted on once; none after a refusal (a 4xx, `dedup_key_conflict` among them), whose Retry is
    /// a new message.
    nonisolated static func messageID(_ id: UUID, after error: Error) -> UUID? {
        guard let refused = error as? CloudError else { return id }
        return refused.status >= 500 || refused.status == 408 || refused.status == 0 ? id : nil
    }

    /// A message's id as tafs cloud reads it: a UUID, in lower case.
    nonisolated static func messageID(_ id: UUID?) -> String? { id?.uuidString.lowercased() }

    /// Why a person reports an answer Coach or a taf wrote (kiff/tafs#421).
    enum ReportReason: String, CaseIterable, Encodable, Identifiable {
        case offensive, harmful, wrong, other
        var id: String { rawValue }
        var title: String {
            switch self {
            case .offensive: return Words.Report.Reason.offensive
            case .harmful: return Words.Report.Reason.harmful
            case .wrong: return Words.Report.Reason.wrong
            case .other: return Words.Report.Reason.other
            }
        }
    }

    /// A report tafs cloud keeps; `new` is false when the person had reported this answer already.
    struct AnswerReport: Decodable, Equatable {
        let id: String
        let at: String
        let new: Bool
    }

    /// Reports one of the taf's answers (or Coach's, by Coach's taf id) by its id, with the
    /// chat or trial it's in. tafs cloud keeps the answer as kiff/agents holds it and a person
    /// at KIFF reads it (kiff/tafs#421, Google Play's rule for content an AI generates).
    func reportAnswer(_ id: String, message: String, reason: ReportReason, note: String?, session: String?) async throws -> AnswerReport {
        struct Body: Encodable { let reason: ReportReason; let note: String?; let session: String? }
        struct Response: Decodable { let report: AnswerReport }
        let r: Response = try await send("POST", "/v1/tafs/\(escaped(id))/messages/\(escaped(message))/report",
                                         body: Body(reason: reason, note: note, session: session))
        return r.report
    }

    /// The person's own chats, trials and notes in tafs, for their rights of access and
    /// portability (kiff/tafs#424): `json`, the answer without `readable`, and `text`, the same
    /// as text. Kept as tafs cloud wrote them; never another person's.
    func exportChats() async throws -> (json: Data, text: String) {
        let data = try await sendData("GET", "/v1/me/chats/export", body: Optional<[String: String]>.none)
        return try Self.splitExport(data)
    }

    /// Splits tafs cloud's export into its two files.
    static func splitExport(_ data: Data) throws -> (json: Data, text: String) {
        guard var body = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw CloudError(status: 0, message: Words.Chat.exportNotWhatTafsCloud)
        }
        let text = body.removeValue(forKey: "readable") as? String ?? ""
        let json = try JSONSerialization.data(withJSONObject: body, options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes])
        return (json, text)
    }

    /// One of a taf's chats, to reopen (kiff/tafs#73): named by its first words.
    struct Chat: Decodable, Equatable, Identifiable {
        let session: String
        let started: Date
        let updated: Date
        let title: String
        var id: String { session }
    }

    /// tafs cloud's words for deleting a chat, in the person's language, sent with each chats-list read (`delete`), so
    /// they're on hand when the network isn't. The app has none of its own: Delete conversation shows only once a read has
    /// brought them all.
    struct DeleteWords: Decodable, Equatable {
        let item: String
        let confirmTitle: String
        let confirmBody: String
        let confirmButton: String
        let failed: String

        enum CodingKeys: String, CodingKey {
            case item, failed
            case confirmTitle = "confirm_title", confirmBody = "confirm_body", confirmButton = "confirm_button"
        }

        /// Every line there: a read with one missing or blank shows no Delete at all.
        var complete: Bool { ![item, confirmTitle, confirmBody, confirmButton, failed].contains(where: KIFFMapping.showsNothing) }
    }

    /// A chats-list read: the chats, newest first, and the words for deleting one when tafs cloud sends them.
    struct ChatsRead: Decodable {
        let chats: [Chat]
        /// Nil from a tafs cloud that doesn't send them yet, or whose words don't read.
        let delete: DeleteWords?

        enum CodingKeys: String, CodingKey { case chats, delete }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            chats = try c.decode([Chat].self, forKey: .chats)
            // Words that don't read leave the list as it is, with no Delete.
            delete = (try? c.decodeIfPresent(DeleteWords.self, forKey: .delete)).flatMap { $0?.complete == true ? $0 : nil }
        }
    }

    /// The taf's chats, newest first.
    func chats(_ id: String) async throws -> [Chat] {
        try await chatsRead(id).chats
    }

    /// The taf's chats, with what tafs cloud sends beside them (the words for deleting one).
    func chatsRead(_ id: String) async throws -> ChatsRead {
        try await send("GET", "/v1/tafs/\(escaped(id))/chats")
    }

    /// Archives one of the taf's chats (kiff/tafs#82): tafs cloud leaves it out of `chats`
    /// and the thread from then on. It isn't deleted.
    func archiveChat(_ id: String, session: String) async throws {
        struct Response: Decodable { let archived: Bool }
        let _: Response = try await send("POST", "/v1/tafs/\(escaped(id))/chats/\(escaped(session))/archive")
    }

    /// The chats the owner archived, to find and reopen one (kiff/tafs#97), with what tafs cloud sends beside them.
    func archivedChatsRead(_ id: String) async throws -> ChatsRead {
        try await send("GET", "/v1/tafs/\(escaped(id))/chats/archived")
    }

    /// Deletes one of the person's own chats for good (docs/api.md): its messages and the files they added, on every
    /// device. tafs cloud decides whose it is: 404 for one that isn't theirs or is already gone, 409 while its run works or
    /// waits on a card, with its words as the refusal's `error`.
    func deleteChat(_ id: String, session: String) async throws {
        struct Response: Decodable { let deleted: Bool? }
        let _: Response = try await send("DELETE", "/v1/tafs/\(escaped(id))/chats/\(escaped(session))")
    }

    /// Puts an archived chat back in the list (kiff/tafs#97).
    func unarchiveChat(_ id: String, session: String) async throws {
        struct Response: Decodable { let archived: Bool }
        let _: Response = try await send("POST", "/v1/tafs/\(escaped(id))/chats/\(escaped(session))/unarchive")
    }

    /// A call a run made that acted and went through (kiff/agents#249).
    struct DoneCall: Equatable {
        let tool: String
        /// What it acted on (a payment's id), when KIFF named it.
        let resource: String?
        /// KIFF's key for the call, its Record line's: where the amount it moved is read.
        var invocation: String? = nil
    }

    /// What a streamed message's run does, as tafs cloud relays it (#60).
    enum StreamEvent: Equatable {
        /// The chat the message went into, first, and the run that answers it.
        /// `message`: tafs cloud's id for the owner's message this stream answers (as
        /// `POST …/messages` gives it); none on a steer, or from an older tafs cloud. `pageTurn`:
        /// the run read the page in front (`page_turn`), so its words' links ask before opening.
        case session(String, newSession: Bool, run: String? = nil, message: String? = nil, pageTurn: Bool = false)
        /// More of the answer, as it is written.
        case text(String)
        /// A tool the agent calls, by name, with what it's doing in a few words when tafs
        /// cloud says ("Checking your Stripe connection…"): never what it was given. `call`
        /// is the call's id, which its `step` names when it ends (kiff/tafs#285).
        case activity(String, step: String? = nil, call: String? = nil)
        /// How a call ended: "done", "error" or "not_made", refused back unmade beside a read
        /// (kiff/tafs#285). A held call is `held`.
        case step(call: String, status: String)
        /// More of the summary of what the taf is thinking (kiff/tafs#285). Kept, never drawn:
        /// the live line (`state`) says what it's doing.
        case thinking(String)
        /// The one line to show while it works (docs/chat.md, "The live line"): `thinking`,
        /// `working` with the step's words or Coach's own progress note, `waiting_for_you` or
        /// `done`. tafs cloud paces it, so the app draws it as it comes.
        case state(String, words: String? = nil)
        /// A run picked back up wrote a message: the conversation has it (kiff/tafs#285).
        case said
        /// A run picked back up went on after a pause, a held call the owner answered: what it
        /// did before is the conversation's, with its own work (the 859 test).
        case part
        /// The agent showed a component: the conversation has it.
        case component
        /// The run stopped: its status, and why. A failed run also says what went through
        /// before it stopped (kiff/agents#249): each call that acted, by tool and what it
        /// acted on. `code` and `words` are tafs cloud's, on a run that failed for a reason it
        /// names (`ai_unavailable`, `ai_limit_*`): said as they are. `retry`: whether sending the message again is safe, by
        /// the thread's `failed.retry` rule (false for a daily AI limit until it resets); nil from a tafs cloud that doesn't
        /// send it, and then the thread decides.
        case end(status: String, stop: String, done: [DoneCall] = [], code: String? = nil, words: String? = nil, retry: Bool? = nil)
        /// The stream broke on tafs cloud's side; the conversation has the rest.
        case broken
        /// The run read a message the owner wrote to it while it went (kiff/tafs#64).
        case taken
        /// KIFF holds the call just made for the owner, at this point of the answer
        /// (kiff/tafs#206): KIFF's id for the owner's decision, and for the call.
        case held(exception: String, invocation: String)
    }

    /// Sends the owner's message with its run streamed: returns once tafs cloud took it,
    /// with the run's events to follow. A refusal throws, as `sendMessage` does.
    func streamMessage(_ id: String, text: String, to target: ChatTarget = .live, files: [AttachmentRef] = [],
                       messageID: UUID? = nil) async throws -> AsyncThrowingStream<StreamEvent, Error> {
        guard let url = URL(string: "/v1/tafs/\(escaped(id))/messages/stream", relativeTo: streamURL) else {
            throw CloudError(status: 0, message: Words.Error.badPath)
        }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        // A run can think for minutes between two words.
        request.timeoutInterval = 900
        request.setValue("text/event-stream", forHTTPHeaderField: "Accept")
        request.setValue(KIFFClient.acceptLanguageHeader, forHTTPHeaderField: "Accept-Language")
        request.setValue(Self.deviceTimeZone(), forHTTPHeaderField: Self.timeZoneHeader)
        request.setValue(Self.app(), forHTTPHeaderField: Self.appHeader)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(MessageBody(text, target, files: files, messageID: messageID))
        guard let token else { throw CloudError(status: 401, message: Words.Error.signInFirst) }
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")

        return try await events(request)
    }

    /// Picks a run of the person's back up (kiff/tafs#285): its steps so far, then the rest
    /// as it goes, until it stops. Only their own run; another's is a 404.
    func resumeRun(_ id: String, run: String, after: Int = 0) async throws -> AsyncThrowingStream<StreamEvent, Error> {
        guard let url = URL(string: "/v1/tafs/\(escaped(id))/runs/\(escaped(run))/stream?after=\(max(0, after))", relativeTo: streamURL) else {
            throw CloudError(status: 0, message: Words.Error.badPath)
        }
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.timeoutInterval = 900
        request.setValue("text/event-stream", forHTTPHeaderField: "Accept")
        request.setValue(KIFFClient.acceptLanguageHeader, forHTTPHeaderField: "Accept-Language")
        request.setValue(Self.deviceTimeZone(), forHTTPHeaderField: Self.timeZoneHeader)
        request.setValue(Self.app(), forHTTPHeaderField: Self.appHeader)
        guard let token else { throw CloudError(status: 401, message: Words.Error.signInFirst) }
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        return try await events(request)
    }

    /// A stream's events, once tafs cloud answered 200; a refusal throws.
    private func events(_ request: URLRequest) async throws -> AsyncThrowingStream<StreamEvent, Error> {
        let (bytes, response) = try await session.bytes(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else {
            var data = Data()
            for try await b in bytes { data.append(b) }
            throw Self.refusal(status, data)
        }
        return AsyncThrowingStream { continuation in
            let reading = Task {
                do {
                    var name = "message"
                    for try await line in bytes.lines {
                        if line.hasPrefix("event:") {
                            name = line.dropFirst(6).trimmingCharacters(in: .whitespaces)
                        } else if line.hasPrefix("data:"), let e = Self.streamEvent(name, data: Data(line.dropFirst(5).utf8)) {
                            continuation.yield(e)
                        }
                    }
                    continuation.finish()
                } catch {
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in reading.cancel() }
        }
    }

    /// Whether a JSON value is the literal `true`. JSONSerialization gives a number and a boolean as the same NSNumber, so
    /// `as? Bool` would take `1` as `true`: only a JSON boolean counts, as the thread's `page_turn` decodes it.
    nonisolated static func isTrue(_ value: Any?) -> Bool {
        guard let n = value as? NSNumber, CFGetTypeID(n) == CFBooleanGetTypeID() else { return false }
        return n.boolValue
    }

    /// One event of tafs cloud's stream, from its name and its line of JSON; nil when unknown.
    nonisolated static func streamEvent(_ name: String, data: Data) -> StreamEvent? {
        let o = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
        switch name {
        case "session":
            return (o["session"] as? String).map {
                .session($0, newSession: o["new_session"] as? Bool ?? false, run: o["run"] as? String,
                         message: (o["message"] as? [String: Any])?["id"] as? String, pageTurn: isTrue(o["page_turn"]))
            }
        case "taken": return .taken
        case "text": return (o["text"] as? String).map(StreamEvent.text)
        case "activity": return (o["tool"] as? String).map { .activity($0, step: o["step"] as? String, call: o["call_id"] as? String) }
        case "step": return (o["call_id"] as? String).map { .step(call: $0, status: o["status"] as? String ?? "done") }
        case "thinking": return (o["text"] as? String).map(StreamEvent.thinking)
        case "state":
            return (o["state"] as? String).map { .state($0, words: (o["words"] as? String).flatMap { $0.trimmingCharacters(in: .whitespaces).isEmpty ? nil : $0 }) }
        case "said": return .said
        case "part": return .part
        case "component": return .component
        case "end":
            let done = (o["done"] as? [[String: Any]] ?? []).compactMap { c in
                (c["tool"] as? String).map { DoneCall(tool: $0, resource: c["resource"] as? String, invocation: c["invocation"] as? String) }
            }
            let said = { (key: String) in (o[key] as? String).flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 } }
            return .end(status: o["status"] as? String ?? "", stop: o["stop"] as? String ?? "", done: done, code: said("code"), words: said("words"),
                        retry: o["retry"] as? Bool)
        case "error": return .broken
        case "held": return .held(exception: o["exception"] as? String ?? "", invocation: o["invocation"] as? String ?? "")
        default: return nil
        }
    }

    // MARK: Setup (kiff/agents#91)

    /// A component as the conversation lists it, with its answer once kiff/agents recorded one.
    /// One the app doesn't know is skipped.
    struct Shown: Decodable, Equatable {
        let at: Date
        let session: String
        let run: String
        let component: SetupComponent
        var answer: CardAnswer?
        /// tafs cloud's key for the card, unique in the thread (kiff/tafs#386); none from a
        /// tafs cloud that doesn't send one.
        var key: String? = nil

        enum CodingKeys: String, CodingKey { case at, session, run, component, answer, key }

        init(at: Date, session: String, run: String, component: SetupComponent, answer: CardAnswer? = nil, key: String? = nil) {
            self.at = at
            self.session = session
            self.run = run
            self.component = component
            self.answer = answer
            self.key = key
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            at = try c.decode(Date.self, forKey: .at)
            session = try c.decode(String.self, forKey: .session)
            run = try c.decode(String.self, forKey: .run)
            component = try c.decode(SetupComponent.self, forKey: .component)
            // An answer the app can't read leaves the card unanswered, never the card out.
            answer = try? c.decodeIfPresent(CardAnswer.self, forKey: .answer)
            key = try? c.decodeIfPresent(String.self, forKey: .key)
        }
    }

    /// A card's answer as kiff/agents recorded it: `by` is "tafs cloud" when tafs cloud answered a
    /// result itself, with its `outcome`: the taf it set up, the version it made, or why it didn't.
    struct CardAnswer: Decodable, Equatable {
        var state = "answered"
        var words = ""
        var by: String?
        var outcome: Outcome?
        /// When it was answered, as tafs cloud writes it; nil from a tafs cloud that doesn't say.
        var at: Date?
        /// An approval card's answer as tafs cloud stores it, settled and in no language: `approved`,
        /// `already approved`, `connected` (a connect step that worked, its Card next), `declined` or
        /// `failed: <why>`, beside `words` in the owner's. What the card reads its outcome from; nil from a
        /// tafs cloud that doesn't send it yet.
        var answer: String?
        /// Coach took the card back (tafs cloud's `taken_back`, with `no_answer`): drawn folded with tafs cloud's words for
        /// it, never as answered and never as still asking.
        var takenBack = false

        struct Outcome: Decodable, Equatable {
            var tafID: String?
            var version: Int?
            var failed: String?
            /// A taf made with no plan: tafs cloud's words that say so ("Choose a plan to start
            /// it."), in the person's language. No run started. nil when it has one.
            var planNeeded: String?
            enum CodingKeys: String, CodingKey { case version, failed, tafID = "taf_id", planNeeded = "plan_needed" }
            private struct PlanNeeded: Decodable { let words: String? }
            init(tafID: String? = nil, version: Int? = nil, failed: String? = nil, planNeeded: String? = nil) {
                self.tafID = tafID; self.version = version; self.failed = failed; self.planNeeded = planNeeded
            }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                tafID = try? c.decodeIfPresent(String.self, forKey: .tafID)
                version = try? c.decodeIfPresent(Int.self, forKey: .version)
                failed = try? c.decodeIfPresent(String.self, forKey: .failed)
                planNeeded = (try? c.decodeIfPresent(PlanNeeded.self, forKey: .planNeeded))?.words?
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                if planNeeded?.isEmpty == true { planNeeded = nil }
            }
        }

        enum CodingKeys: String, CodingKey { case state, words, by, outcome, at, answer, takenBack = "taken_back" }

        init(state: String = "answered", words: String = "", by: String? = nil, outcome: Outcome? = nil, at: Date? = nil, answer: String? = nil) {
            self.state = state
            self.words = words
            self.by = by
            self.outcome = outcome
            self.at = at
            self.answer = answer
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            state = try c.decodeIfPresent(String.self, forKey: .state) ?? "answered"
            words = try c.decodeIfPresent(String.self, forKey: .words) ?? ""
            by = try c.decodeIfPresent(String.self, forKey: .by)
            outcome = try? c.decodeIfPresent(Outcome.self, forKey: .outcome)
            at = (try? c.decodeIfPresent(String.self, forKey: .at)).flatMap { $0 }.flatMap(Self.date)
            answer = (try? c.decodeIfPresent(String.self, forKey: .answer)).flatMap { $0 }
            takenBack = ((try? c.decodeIfPresent(Bool.self, forKey: .takenBack)) ?? nil) ?? false
        }

        private static func date(_ raw: String) -> Date? {
            let precise = ISO8601DateFormatter()
            precise.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            return precise.date(from: raw) ?? ISO8601DateFormatter().date(from: raw)
        }
    }

    private struct LenientShown: Decodable {
        let shown: Shown?
        init(from decoder: Decoder) throws { shown = try? Shown(from: decoder) }
    }

    /// The recipes a new Coach conversation opens to (`GET /v1/recipes`, kiff/tafs#476), by
    /// category, as tafs cloud sends them: a recipe is a job and the words to say to Coach. The
    /// app draws them and keeps no list of its own.
    struct Recipes: Decodable, Equatable {
        struct Category: Decodable, Equatable {
            let id: String
            let title: String
            /// The category's colour, tafs cloud's token for light and dark, for its chip and its
            /// cards' edge; nil from a tafs cloud from before colours, or one the app can't read.
            var color: Tint? = nil
            private enum CodingKeys: String, CodingKey { case id, title, color }
            init(id: String, title: String, color: Tint? = nil) { self.id = id; self.title = title; self.color = color }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                id = try c.decode(String.self, forKey: .id)
                title = try c.decode(String.self, forKey: .title)
                color = (try? c.decodeIfPresent(Tint.self, forKey: .color)) ?? nil
            }
        }
        /// A colour as tafs cloud sends it, `#RRGGBB` for light and for dark. Either one not
        /// readable, there's no colour: the app never guesses one.
        struct Tint: Decodable, Equatable {
            let light: UInt32
            let dark: UInt32
            init(light: UInt32, dark: UInt32) { self.light = light; self.dark = dark }
            private enum CodingKeys: String, CodingKey { case light, dark }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                guard let l = Self.hex(try c.decode(String.self, forKey: .light)),
                      let d = Self.hex(try c.decode(String.self, forKey: .dark)) else {
                    throw DecodingError.dataCorruptedError(forKey: .light, in: c, debugDescription: "not #RRGGBB")
                }
                light = l; dark = d
            }
            /// `#RRGGBB`, and only that.
            static func hex(_ s: String) -> UInt32? {
                guard s.count == 7, s.first == "#" else { return nil }
                let digits = s.dropFirst()
                guard digits.allSatisfy(\.isHexDigit) else { return nil }
                return UInt32(digits, radix: 16)
            }
        }
        /// One of the apps a recipe's taf uses, as tafs cloud names it, with its logo's path on
        /// tafs cloud (`/v1/logos/{key}`) when there is one.
        struct App: Decodable, Equatable {
            let name: String
            var logo: String? = nil
            private enum CodingKeys: String, CodingKey { case name, logo }
            init(name: String, logo: String? = nil) { self.name = name; self.logo = logo }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                name = try c.decode(String.self, forKey: .name)
                logo = (try? c.decodeIfPresent(String.self, forKey: .logo)) ?? nil
            }
        }
        /// The Card a recipe's taf would have, as its file says it: what it does on its own,
        /// asks first, and never does.
        struct Card: Decodable, Equatable {
            var allows: [String] = []
            var holds: [String] = []
            var never: [String] = []
            private enum CodingKeys: String, CodingKey { case allows, holds, never }
            init(allows: [String] = [], holds: [String] = [], never: [String] = []) {
                self.allows = allows; self.holds = holds; self.never = never
            }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                allows = (try? c.decodeIfPresent([String].self, forKey: .allows)) ?? []
                holds = (try? c.decodeIfPresent([String].self, forKey: .holds)) ?? []
                never = (try? c.decodeIfPresent([String].self, forKey: .never)) ?? []
            }
        }
        /// One recipe: its title and line, and `say`, what a tap puts in Coach's message box for
        /// the person to edit and send. On Home its `headline` (the problem it ends) leads, then
        /// `line`; its sheet adds `today` (what that costs today) and its `card`.
        struct Recipe: Decodable, Equatable, Identifiable {
            let id: String
            let title: String
            var category: String = ""
            var line: String = ""
            var say: String = ""
            var headline: String = ""
            var today: String = ""
            var card = Card()
            /// The apps its taf uses, one per connection, in tafs cloud's order.
            var apps: [App] = []
            /// Every app it needs is connected on the account already.
            var connected = false
            /// A taf on the account was built from it.
            var running = false
            /// tafs cloud's line for a job whose proof run passed ("Proved on a test help desk."),
            /// drawn as sent; empty for a job with none.
            var proved = ""
            /// What the job reported after that run, as tafs cloud sends it; empty with none.
            var sample = ""
            private enum CodingKeys: String, CodingKey { case id, title, category, line, say, headline, today, card, apps, connected, running, proved, sample }
            init(id: String, title: String, category: String = "", line: String = "", say: String = "",
                 headline: String = "", today: String = "", card: Card = Card(), apps: [App] = [],
                 connected: Bool = false, running: Bool = false, proved: String = "", sample: String = "") {
                self.id = id; self.title = title; self.category = category; self.line = line; self.say = say
                self.headline = headline; self.today = today; self.card = card
                self.apps = apps; self.connected = connected; self.running = running
                self.proved = proved; self.sample = sample
            }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                id = try c.decode(String.self, forKey: .id)
                title = try c.decode(String.self, forKey: .title)
                category = try c.decodeIfPresent(String.self, forKey: .category) ?? ""
                line = try c.decodeIfPresent(String.self, forKey: .line) ?? ""
                say = try c.decodeIfPresent(String.self, forKey: .say) ?? ""
                headline = (try? c.decodeIfPresent(String.self, forKey: .headline)) ?? ""
                today = (try? c.decodeIfPresent(String.self, forKey: .today)) ?? ""
                card = (try? c.decodeIfPresent(Card.self, forKey: .card)) ?? Card()
                apps = ((try? c.decodeIfPresent([LenientItem<App>].self, forKey: .apps)) ?? nil)?.compactMap(\.value) ?? []
                connected = ((try? c.decodeIfPresent(Bool.self, forKey: .connected)) ?? nil) ?? false
                running = ((try? c.decodeIfPresent(Bool.self, forKey: .running)) ?? nil) ?? false
                // Anything but words (a flag, a list) is no line: the sheet draws only what reads.
                proved = (((try? c.decodeIfPresent(String.self, forKey: .proved)) ?? nil) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                sample = (((try? c.decodeIfPresent(String.self, forKey: .sample)) ?? nil) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            }
            /// What leads the recipe on Home and on its sheet: the problem it ends; its title
            /// from a tafs cloud from before headlines.
            var lead: String { headline.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? title : headline }
        }
        /// Home with no taf: `shown`, the recipes are listed under `words`; not shown, `words`
        /// is Home's empty line. `ownWords` ("Say it in your own words") leads Home's list for
        /// someone who manages tafs; nil when tafs cloud sent none.
        struct Home: Decodable, Equatable {
            /// "Say it in your own words" and its line, in the person's language.
            struct OwnWords: Decodable, Equatable {
                var title = ""
                var line = ""
                init(title: String = "", line: String = "") { self.title = title; self.line = line }
                init(from decoder: Decoder) throws {
                    let c = try decoder.container(keyedBy: CodingKeys.self)
                    title = ((try? c.decodeIfPresent(String.self, forKey: .title)) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                    line = ((try? c.decodeIfPresent(String.self, forKey: .line)) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                }
                private enum CodingKeys: String, CodingKey { case title, line }
            }
            /// A first taf to try on the empty Home (first-run v2), as tafs cloud picks it: the first proved job written
            /// in the person's language, its title, its one line and the words Set it up with Coach puts in Coach's box.
            struct FirstTaf: Decodable, Equatable {
                var title = ""
                var line = ""
                var say = ""
                init(title: String = "", line: String = "", say: String = "") { self.title = title; self.line = line; self.say = say }
                init(from decoder: Decoder) throws {
                    let c = try decoder.container(keyedBy: CodingKeys.self)
                    title = ((try? c.decodeIfPresent(String.self, forKey: .title)) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                    line = ((try? c.decodeIfPresent(String.self, forKey: .line)) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                    say = ((try? c.decodeIfPresent(String.self, forKey: .say)) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                }
                private enum CodingKeys: String, CodingKey { case title, line, say }
                /// Whole: a title, a line and words for Coach. Anything less is no card.
                var whole: Bool { !title.isEmpty && !line.isEmpty && !say.isEmpty }
            }
            var shown = false
            var words = ""
            var ownWords: OwnWords?
            var firstTaf: FirstTaf?
            private enum CodingKeys: String, CodingKey { case shown, words, ownWords = "own_words", firstTaf = "first_taf" }
            init(shown: Bool = false, words: String = "", ownWords: OwnWords? = nil, firstTaf: FirstTaf? = nil) {
                self.shown = shown; self.words = words; self.ownWords = ownWords; self.firstTaf = firstTaf
            }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                shown = (try? c.decodeIfPresent(Bool.self, forKey: .shown)) ?? false
                words = (try? c.decodeIfPresent(String.self, forKey: .words)) ?? ""
                // A row with no title isn't one.
                ownWords = (try? c.decodeIfPresent(OwnWords.self, forKey: .ownWords)).flatMap { $0?.title.isEmpty == false ? $0 : nil }
                // A first taf with a word missing isn't one.
                firstTaf = (try? c.decodeIfPresent(FirstTaf.self, forKey: .firstTaf)).flatMap { $0?.whole == true ? $0 : nil }
            }
        }
        /// The recipe sheet's words, in the person's language: its three zones and its button.
        struct Labels: Decodable, Equatable {
            var allows = ""
            var holds = ""
            var never = ""
            var hand = ""
            private enum CodingKeys: String, CodingKey { case allows, holds, never, hand }
            init(allows: String = "", holds: String = "", never: String = "", hand: String = "") {
                self.allows = allows; self.holds = holds; self.never = never; self.hand = hand
            }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                allows = (try? c.decodeIfPresent(String.self, forKey: .allows)) ?? ""
                holds = (try? c.decodeIfPresent(String.self, forKey: .holds)) ?? ""
                never = (try? c.decodeIfPresent(String.self, forKey: .never)) ?? ""
                hand = (try? c.decodeIfPresent(String.self, forKey: .hand)) ?? ""
            }
        }
        /// One zone of a recipe's Card on its sheet: its title and its lines.
        struct Zone: Equatable, Identifiable {
            let id: String
            let title: String
            let lines: [String]
        }
        var categories: [Category] = []
        var recipes: [Recipe] = []
        /// Whether tafs cloud shows them now: only while the account has no live taf and its
        /// suggestions are on; else none come.
        var shown = true
        var suggestions: Suggestions?
        /// What Home shows with no taf; nil from a tafs cloud from before it.
        var home: Home?
        /// The recipe sheet's words; nil from a tafs cloud from before them.
        var labels: Labels?
        private enum CodingKeys: String, CodingKey { case categories, recipes, shown, suggestions, home, labels }
        init(categories: [Category] = [], recipes: [Recipe] = [], shown: Bool = true, suggestions: Suggestions? = nil,
             home: Home? = nil, labels: Labels? = nil) {
            self.categories = categories; self.recipes = recipes; self.shown = shown; self.suggestions = suggestions
            self.home = home; self.labels = labels
        }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            categories = try c.decodeIfPresent([Category].self, forKey: .categories) ?? []
            recipes = try c.decodeIfPresent([Recipe].self, forKey: .recipes) ?? []
            shown = try c.decodeIfPresent(Bool.self, forKey: .shown) ?? true
            suggestions = try? c.decodeIfPresent(Suggestions.self, forKey: .suggestions)
            home = try? c.decodeIfPresent(Home.self, forKey: .home)
            labels = try? c.decodeIfPresent(Labels.self, forKey: .labels)
        }
        /// Whether Home with no taf lists the recipes: tafs cloud says so (`home.shown`), and
        /// the sheet's words came with them.
        var homeListsRecipes: Bool { home?.shown == true && labels != nil && !byCategory.isEmpty }
        /// "Say it in your own words", leading Home's list; nil when tafs cloud sent none.
        var homeOwnWords: Home.OwnWords? { home?.ownWords }
        /// A first taf to try (first-run v2), exactly as tafs cloud names it (`home.first_taf`): it picks the job (the first
        /// proved one written in the person's language), and the app never picks one of its own. Nil while the list isn't
        /// shown, or when tafs cloud sent none.
        var firstToTry: Home.FirstTaf? {
            guard shown else { return nil }
            return home?.firstTaf
        }
        /// tafs cloud's line for Home with no taf; nil when it sent none.
        var homeWords: String? {
            guard let w = home?.words.trimmingCharacters(in: .whitespacesAndNewlines), !w.isEmpty else { return nil }
            return w
        }
        /// The categories Home lists, narrowed to `picked` when one is: nothing picked is all of
        /// them, and a category no longer listed narrows nothing.
        func groups(picked: String?) -> [(category: Category, recipes: [Recipe])] {
            let all = byCategory
            guard let picked, all.contains(where: { $0.category.id == picked }) else { return all }
            return all.filter { $0.category.id == picked }
        }
        /// The zones a recipe's sheet draws, in order (does on its own, asks first, never does),
        /// titled by `labels`: a zone its Card leaves empty isn't one.
        func zones(of recipe: Recipe) -> [Zone] {
            let l = labels ?? Labels()
            return [Zone(id: "allows", title: l.allows, lines: recipe.card.allows),
                    Zone(id: "holds", title: l.holds, lines: recipe.card.holds),
                    Zone(id: "never", title: l.never, lines: recipe.card.never)]
                .filter { !$0.lines.isEmpty }
        }
        /// The words of the sheet's button that hands the recipe to Coach; nil when none came.
        var handWords: String? {
            guard let w = labels?.hand.trimmingCharacters(in: .whitespacesAndNewlines), !w.isEmpty else { return nil }
            return w
        }
        /// Each category in tafs cloud's order, with its recipes; a category with none isn't shown.
        var byCategory: [(category: Category, recipes: [Recipe])] {
            categories.map { c in (c, recipes.filter { $0.category == c.id }) }.filter { !$0.recipes.isEmpty }
        }
    }

    /// The account's "Show suggestions" setting, kept in tafs cloud: whether it's on, and tafs
    /// cloud's words for it.
    struct Suggestions: Decodable, Equatable {
        var show = true
        var words = ""
        private enum CodingKeys: String, CodingKey { case show, words }
        init(show: Bool = true, words: String = "") { self.show = show; self.words = words }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            show = try c.decodeIfPresent(Bool.self, forKey: .show) ?? true
            words = try c.decodeIfPresent(String.self, forKey: .words) ?? ""
        }
    }

    func recipes() async throws -> Recipes {
        try await send("GET", "/v1/recipes")
    }

    /// Every ready-made job, reachable at any time (`GET /v1/recipes/gallery`): the full
    /// gallery behind + New, and the short strip under the tafs list. tafs cloud decides what
    /// each shows and in what order; the app draws it.
    struct Gallery: Decodable, Equatable {
        /// The strip under the tafs list: shown or not, its title, and the jobs, in order.
        struct Strip: Decodable, Equatable {
            var shown = false
            var title = ""
            var ids: [String] = []
            private enum CodingKeys: String, CodingKey { case shown, title, ids }
            init(shown: Bool = false, title: String = "", ids: [String] = []) { self.shown = shown; self.title = title; self.ids = ids }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                shown = ((try? c.decodeIfPresent(Bool.self, forKey: .shown)) ?? nil) ?? false
                title = ((try? c.decodeIfPresent(String.self, forKey: .title)) ?? nil) ?? ""
                ids = ((try? c.decodeIfPresent([String].self, forKey: .ids)) ?? nil) ?? []
            }
        }
        /// The gallery's own words: its title, and the row that opens Coach with nothing in it.
        struct Words: Decodable, Equatable {
            var title = ""
            /// The heading over every job ("All jobs").
            var all = ""
            var ownWords = ""
            var ownWordsLine = ""
            /// Browsing, with nothing created: Home's row and the gallery's title ("Explore jobs").
            var explore = ""
            /// The row under the strip ("See all jobs").
            var seeAll = ""
            /// A browsed job's only action ("Try it with Coach").
            var tryIt = ""
            /// The label over a job's sample ("What it reported after its test run").
            var sample = ""
            private enum CodingKeys: String, CodingKey {
                case title, all, ownWords = "own_words", ownWordsLine = "own_words_line"
                case explore, seeAll = "see_all", tryIt = "try", sample
            }
            init(title: String = "", all: String = "", ownWords: String = "", ownWordsLine: String = "",
                 explore: String = "", seeAll: String = "", tryIt: String = "", sample: String = "") {
                self.title = title; self.all = all; self.ownWords = ownWords; self.ownWordsLine = ownWordsLine
                self.explore = explore; self.seeAll = seeAll; self.tryIt = tryIt; self.sample = sample
            }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                title = ((try? c.decodeIfPresent(String.self, forKey: .title)) ?? nil) ?? ""
                all = ((try? c.decodeIfPresent(String.self, forKey: .all)) ?? nil) ?? ""
                ownWords = ((try? c.decodeIfPresent(String.self, forKey: .ownWords)) ?? nil) ?? ""
                ownWordsLine = ((try? c.decodeIfPresent(String.self, forKey: .ownWordsLine)) ?? nil) ?? ""
                explore = ((try? c.decodeIfPresent(String.self, forKey: .explore)) ?? nil) ?? ""
                seeAll = ((try? c.decodeIfPresent(String.self, forKey: .seeAll)) ?? nil) ?? ""
                tryIt = ((try? c.decodeIfPresent(String.self, forKey: .tryIt)) ?? nil) ?? ""
                sample = ((try? c.decodeIfPresent(String.self, forKey: .sample)) ?? nil) ?? ""
            }
        }
        var categories: [Recipes.Category] = []
        var recipes: [Recipes.Recipe] = []
        var strip = Strip()
        var words = Words()
        /// The job sheet's words; nil from a tafs cloud that sends none with the gallery.
        var labels: Recipes.Labels?
        private enum CodingKeys: String, CodingKey { case categories, recipes, strip, words, labels }
        init(categories: [Recipes.Category] = [], recipes: [Recipes.Recipe] = [], strip: Strip = Strip(),
             words: Words = Words(), labels: Recipes.Labels? = nil) {
            self.categories = categories; self.recipes = recipes; self.strip = strip; self.words = words; self.labels = labels
        }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            categories = ((try? c.decodeIfPresent([LenientItem<Recipes.Category>].self, forKey: .categories)) ?? nil)?.compactMap(\.value) ?? []
            recipes = ((try? c.decodeIfPresent([LenientItem<Recipes.Recipe>].self, forKey: .recipes)) ?? nil)?.compactMap(\.value) ?? []
            strip = ((try? c.decodeIfPresent(Strip.self, forKey: .strip)) ?? nil) ?? Strip()
            words = ((try? c.decodeIfPresent(Words.self, forKey: .words)) ?? nil) ?? Words()
            labels = (try? c.decodeIfPresent(Recipes.Labels.self, forKey: .labels)) ?? nil
        }
        /// The gallery as recipes, so it draws as Home's list does, its sheet with `labels`
        /// (the gallery's, else `fallback`'s, from `/v1/recipes`).
        func asRecipes(labels fallback: Recipes.Labels? = nil) -> Recipes {
            Recipes(categories: categories, recipes: recipes, labels: labels ?? fallback)
        }
        /// The words of the row under the strip that opens every job: tafs cloud's "See all
        /// jobs" (`words.see_all`), else its heading for them ("All jobs") from a tafs cloud from
        /// before it. Nil when it sends neither, or the strip already shows every job.
        var seeAll: String? {
            guard recipes.count > stripRecipes.count else { return nil }
            return Self.said(words.seeAll) ?? Self.said(words.all)
        }
        /// The words of Home's row that opens the jobs to browse, with nothing created
        /// (`words.explore`). Nil when tafs cloud sends none or lists no job: then no row, and
        /// no words of the app's own.
        var explore: String? { recipes.isEmpty ? nil : Self.said(words.explore) }
        /// The gallery's title: browsing, tafs cloud's "Explore jobs" where it sends it; else,
        /// and from + New, its title.
        func title(browse: Bool) -> String { (browse ? Self.said(words.explore) : nil) ?? words.title }
        /// The words of a job's one button, which hands it to Coach: browsing, "Try it with
        /// Coach" (`words.try`); else, and from a tafs cloud from before it, the sheet's own
        /// (`labels.hand`). Nil when none came: no button.
        func handWords(browse: Bool, labels: Recipes.Labels?) -> String? {
            (browse ? Self.said(words.tryIt) : nil) ?? Self.said(labels?.hand ?? "")
        }
        /// The label over a job's sample; nil when tafs cloud sends none.
        var sampleLabel: String? { Self.said(words.sample) }
        private static func said(_ words: String) -> String? {
            let w = words.trimmingCharacters(in: .whitespacesAndNewlines)
            return w.isEmpty ? nil : w
        }
        /// The strip's jobs, in tafs cloud's order: an id the gallery doesn't list is skipped.
        /// None when tafs cloud doesn't show it.
        var stripRecipes: [Recipes.Recipe] {
            guard strip.shown else { return [] }
            return strip.ids.compactMap { id in recipes.first { $0.id == id } }
        }
        /// The category a recipe is in, for its colour.
        func category(of recipe: Recipes.Recipe) -> Recipes.Category? { categories.first { $0.id == recipe.category } }
    }

    func recipesGallery() async throws -> Gallery {
        try await send("GET", "/v1/recipes/gallery")
    }

    /// Where an app's logo loads from: a path tafs cloud sent, `/v1/logos/` and the 32 lowercase
    /// hex of the key tafs cloud mints, as Android checks it, on tafs cloud itself. Anything else,
    /// an absolute URL or another path, loads nothing: the phone only ever asks tafs cloud, so no
    /// one else sees its address.
    func logoURL(_ path: String?) -> URL? {
        let prefix = "/v1/logos/"
        guard let path, path.hasPrefix(prefix) else { return nil }
        let key = path.utf8.dropFirst(prefix.utf8.count)
        guard key.count == 32, key.allSatisfy({ (0x30...0x39).contains($0) || (0x61...0x66).contains($0) }) else { return nil }
        return URL(string: path, relativeTo: baseURL)?.absoluteURL
    }

    /// The account's "Show suggestions" setting, with tafs cloud's words for it.
    func suggestions() async throws -> Suggestions {
        struct Response: Decodable { let suggestions: Suggestions }
        let r: Response = try await send("GET", "/v1/me/suggestions")
        return r.suggestions
    }

    /// Turns the account's suggestions off for good, or on again: for the people who manage its
    /// tafs (403 otherwise).
    func setSuggestions(_ show: Bool) async throws -> Suggestions {
        struct Body: Encodable { let show: Bool }
        struct Response: Decodable { let suggestions: Suggestions }
        let r: Response = try await send("PUT", "/v1/me/suggestions", body: Body(show: show))
        return r.suggestions
    }

    /// The header that tells tafs cloud this app checks the item tools in Coach's batch (contracts/setup-start-items.json).
    nonisolated static let itemToolsHeader = "X-Tafs-Item-Tools"

    /// The account's Setup, or nil before it is started.
    func setup() async throws -> CloudTaf? { try await setupRead().setup }

    /// The account's Coach and its tools as KIFF has them, from the one read (docs/api.md).
    /// Sends this phone's time zone (`X-Time-Zone`): for a new account still on UTC, tafs cloud sets
    /// it in KIFF and answers `time_zone`, so the first run asks no question about it.
    func setupRead() async throws -> (setup: CloudTaf?, tools: CoachTools?, start: CoachStart?, timeZone: String?) {
        struct Response: Decodable {
            let setup: CloudTaf?
            let timeZone: String?
            enum CodingKeys: String, CodingKey { case setup, timeZone = "time_zone" }
        }
        // `X-Tafs-Item-Tools: 1`: this app checks the item tools' connections (`CardStepCheck.batchMatches`), so tafs cloud
        // may add them to Coach's batch and step. Without it, the batch is Coach's tools alone.
        let data = try await sendData("GET", "/v1/setup", body: Optional<[String: String]>.none,
                                      headers: ["X-Time-Zone": TimeZone.current.identifier, Self.itemToolsHeader: "1"])
        let r = try KIFFClient.decoder.decode(Response.self, from: data)
        let zone = r.timeZone.flatMap { TimeZone(identifier: $0) == nil ? nil : $0 }
        return (r.setup, CoachTools.read(data), r.setup == nil ? CoachStart.read(data) : nil, zone)
    }

    /// Coach's first start under one fingerprint (`GET /v1/setup`'s `start`, docs/api.md): for
    /// an account with no Coach yet, the requests the phone signs once, as tafs cloud built them.
    /// The tools batch for the gateway (`connect`) and Coach's agent draft with its Cards (`draft`)
    /// under one `kiff.requests.v1`; or, with every tool already connected, the draft alone
    /// (`kiff.request.v1`). The phone builds neither, and sends each body as these bytes.
    struct CoachStart: Equatable {
        struct Request: Equatable {
            let id: String
            let method: String
            let path: String
            /// For KIFF's gateway, not its API.
            let gateway: Bool
            let body: Data
            var lines: [String] = []
            /// KIFF's own words for the Cards the draft would issue, from its preview (the draft only).
            var cardTitle: String? = nil
            var cards: [CoachTools.CardDraft.Words] = []
        }
        /// Start's own words: the one line before it, its button, and what it does. With them,
        /// Start's screen draws Coach's Cards under them and the one tap signs: no step of its own.
        struct Words: Equatable {
            var lead = ""
            var start = ""
            var does = ""
            /// The Card step before the signature (tafs#2091's words, docs/coach.md): its title, its four lines, the label of
            /// the fold over KIFF's own words for the Cards, and a whole-sentence button for each way a device approves.
            var title = ""
            var allows = ""
            var asks = ""
            var sign = ""
            var stop = ""
            var exact = ""
            var giveFingerprint = ""
            var giveFace = ""
            /// The one line in place of the message box while the Card step waits (`card_step_locked`); empty from a tafs
            /// cloud that doesn't send it yet.
            var locked = ""

            /// The button for this phone's way of approving, as a whole sentence; empty when tafs cloud sent none for it.
            func give(face: Bool) -> String { face ? giveFace : giveFingerprint }

            /// Every line of the Card step there, the button for this device's way of approving included: then Start's screen
            /// is the Card step. Anything missing, and it's Start's screen as before.
            func cardStep(face: Bool) -> Bool {
                // A line that draws nothing (`KIFFMapping.showsNothing`) is missing too: the step never shows a blank line or button.
                ![title, allows, asks, sign, stop, exact, give(face: face)].contains(where: KIFFMapping.showsNothing)
            }
        }
        var state = "unknown"
        var scheme = ""
        var agentID = ""
        var requests: [Request] = []
        var step: CoachTools.Step? = nil
        var taken: String? = nil
        /// nil from a tafs cloud from before them, or without a line or a button: the step opens as before.
        var words: Words? = nil
        /// Coach talks before its own Cards (tafs cloud's `talks_first`): the start is Coach's
        /// agent alone, a draft with no Cards, signed by the device key with no Face ID, so a person writes to Coach at once.
        var talksFirst = false

        var connect: Request? { requests.first { $0.id == "connect" } }
        var draft: Request? { requests.first { $0.id == "draft" } }
        /// The pair, signed once: both requests and the scheme that names two.
        var together: Bool { scheme == RequestsTogether.scheme && connect != nil && draft != nil }
        /// Something the phone can sign and send now: the pair, or the draft alone.
        var startable: Bool {
            guard state == "to_give", let draft, draft.method == "POST", draft.path == "/v1/me/agent-drafts", !draft.gateway else { return false }
            // Never Cards the person hasn't read in KIFF's own words.
            guard !draft.cards.isEmpty else { return false }
            // Nor a Card that opens a category or is scoped without KIFF's lines drawn for it: Start isn't offered, so no
            // Face ID is asked for a start that can't happen (`startCoachTogether` still refuses it, the second lock).
            guard !KIFFClient.cardsUnworded(body: draft.body, drawn: draft.cards.map(\.lines)) else { return false }
            if let connect { return together && connect.method == "POST" && connect.path == "/v1/connections/batch" && connect.gateway }
            return scheme == "kiff.request.v1"
        }

        /// A talks-first start the phone may send with the device key alone: exactly one `kiff.request.v1` draft for Coach's
        /// own agent, `POST /v1/me/agent-drafts` to KIFF's API, whose body asks for an agent with no Card (`no_tools: true`)
        /// and carries none. Anything more (a Card, a batch, another agent) needs the fingerprint, so it isn't this.
        func talksFirstStartable(coachAgent: String) -> Bool {
            guard talksFirst, state == "to_give", scheme == "kiff.request.v1", requests.count == 1, let draft,
                  draft.method == "POST", draft.path == "/v1/me/agent-drafts", !draft.gateway, draft.cards.isEmpty,
                  agentID == coachAgent,
                  let body = (try? JSONSerialization.jsonObject(with: draft.body)) as? [String: Any] else { return false }
            // A JSON `true`, never a `1` (`isTrue`).
            guard Set(body.keys).isSubset(of: ["agent_id", "label", "no_tools"]), body["agent_id"] as? String == coachAgent,
                  TafsCloud.isTrue(body["no_tools"]) else { return false }
            return true
        }

        /// Start on its own screen, in tafs cloud's words, with what's signed drawn under them:
        /// the one tap signs, and there's no step to open.
        var oneScreen: Bool { startable && words != nil }

        /// Start's screen is the Card step (docs/coach.md): every line of it sent, for this device's way of approving.
        func cardStep(face: Bool) -> Bool { oneScreen && words?.cardStep(face: face) == true }

        /// Whether the plain list the Card step shows is exactly what the draft signs (`CardStepCheck`): false, and the Card
        /// step asks for no signature.
        var cardStepSigns: Bool {
            guard let draft, let step else { return false }
            return CardStepCheck.matches(step: step, draft: draft.body, agent: agentID)
        }

        /// Whether the tools batch signed with it (when there is one) connects only the step's tools, as Coach's own control
        /// server at this app's tafs cloud (`mcp`): false, and nothing is signed.
        func batchSigns(mcp: String) -> Bool {
            guard let connect else { return true }
            guard let step else { return false }
            return CardStepCheck.batchMatches(step: step, batch: connect.body, mcp: mcp)
        }

        /// What the tools step draws for it: its words, the batch's lines, and what's to give.
        var tools: CoachTools {
            var t = CoachTools()
            t.state = state
            t.taken = taken
            if let connect { t.connect = .init(body: connect.body, lines: connect.lines) }
            // Coach's Cards in KIFF's words, drawn beside what's signed: the draft's own body.
            if let draft { t.card = .init(body: draft.body, cardTitle: draft.cardTitle, cards: draft.cards) }
            t.step = step
            return t
        }

        /// Read from `GET /v1/setup`'s answer; nil from a tafs cloud that sends no `start`.
        static func read(_ response: Data) -> CoachStart? {
            guard let raw = RawJSON.value(of: "start", in: response) else { return nil }
            return parse(raw)
        }

        /// One object of requests to sign once, as `start` and, for a Coach that exists, `tools`
        /// carry them (docs/api.md): its state, scheme, requests and step.
        static func parse(_ raw: Data) -> CoachStart? {
            guard let fields = (try? JSONSerialization.jsonObject(with: raw)) as? [String: Any] else { return nil }
            var s = CoachStart()
            s.state = fields["state"] as? String ?? "unknown"
            s.scheme = fields["scheme"] as? String ?? ""
            s.agentID = fields["agent_id"] as? String ?? ""
            s.taken = fields["taken"] as? String
            s.talksFirst = TafsCloud.isTrue(fields["talks_first"])
            if let list = RawJSON.value(of: "requests", in: raw), let items = RawJSON.elements(of: list) {
                s.requests = items.compactMap { item in
                    guard let f = (try? JSONSerialization.jsonObject(with: item)) as? [String: Any],
                          let id = f["id"] as? String, let method = f["method"] as? String, let path = f["path"] as? String,
                          let body = RawJSON.value(of: "body", in: item) else { return nil }
                    // KIFF's words for the Cards, as tafs cloud reads them for the tools step's `card`.
                    let cards: [CoachTools.CardDraft.Words] = (f["cards"] as? [Any] ?? []).compactMap { item in
                        guard let c = item as? [String: Any] else { return nil }
                        let title = (c["title"] as? String) ?? (c["card_title"] as? String) ?? (c["label"] as? String)
                        let lines = (c["lines"] as? [Any])?.compactMap { $0 as? String } ?? []
                        if title == nil && lines.isEmpty { return nil }
                        return CoachTools.CardDraft.Words(title: title ?? "", lines: lines)
                    }
                    return Request(id: id, method: method, path: path, gateway: f["gateway"] as? Bool ?? false, body: body,
                                   lines: (f["lines"] as? [Any])?.compactMap { $0 as? String } ?? [],
                                   cardTitle: f["card_title"] as? String, cards: cards)
                }
            }
            if let step = RawJSON.value(of: "coach_tools_step", in: raw) { s.step = try? JSONDecoder().decode(CoachTools.Step.self, from: step) }
            if let w = fields["words"] as? [String: Any] {
                func said(_ key: String) -> String { ((w[key] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }
                var words = Words(lead: said("lead"), start: said("start"), does: said("does"))
                let lines = w["lines"] as? [String: Any] ?? [:]
                let buttons = w["buttons"] as? [String: Any] ?? [:]
                func line(_ d: [String: Any], _ key: String) -> String { ((d[key] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }
                words.title = said("title"); words.exact = said("exact")
                words.allows = line(lines, "allows"); words.asks = line(lines, "asks"); words.sign = line(lines, "sign"); words.stop = line(lines, "stop")
                words.giveFingerprint = line(buttons, "fingerprint"); words.giveFace = line(buttons, "face")
                words.locked = said("locked")
                if !KIFFMapping.showsNothing(words.lead), !KIFFMapping.showsNothing(words.start) { s.words = words }
            }
            return s
        }
    }

    /// The Card step's shown = signed (docs/coach.md, "Coach's tools step"): the plain list the step shows, each tool with its
    /// Card, its limit a day and whether past it the call waits for the person, against the Cards' draft the one approval signs,
    /// compared on structured fields and failing closed. Each signed Card is read on an allowlist: its id, its subject (the
    /// draft's own agent), the gateway domain, `on_exceed` (`owner` or `refuse`, with a hold's expiry only on `owner`), grants
    /// that name an action and nothing else, and exactly one aggregate, a count a calendar day. Anything else on a Card, a grant
    /// or the aggregate is a mismatch, and so is a tool, a Card or an action on one side only.
    enum CardStepCheck {
        private static let cardKeys: Set<String> = ["id", "subject", "domain", "on_exceed", "hold_expiry", "grants", "aggregates"]
        private static let aggregateKeys: Set<String> = ["quantity", "limit", "window"]

        struct Signed: Hashable {
            let card: String
            let tool: String
            let limit: Int
            let asks: Bool
        }

        static func matches(step: CoachTools.Step, draft: Data, agent: String) -> Bool {
            guard let shown = shown(step), let signed = signed(draft, agent: agent) else { return false }
            return !shown.isEmpty && shown == signed
        }

        private static let connectionKeys: Set<String> = ["name", "url", "tool", "mode", "audience", "control", "idempotency_argument", "read_only", "replace"]

        /// The four item tools, the only ones connected at tafs cloud's items server (`/v1/items/mcp`), and the two of them
        /// that only read.
        static let itemTools: Set<String> = ["tafs_create_item", "tafs_update_item", "tafs_list_items", "tafs_read_item"]
        static let itemReads: Set<String> = ["tafs_list_items", "tafs_read_item"]

        /// tafs cloud's items server, from its Coach server: the same base, `/v1/mcp` → `/v1/items/mcp`; nil for any other shape.
        static func itemsURL(mcp: String) -> String? {
            guard mcp.hasSuffix("/v1/mcp") else { return nil }
            return String(mcp.dropLast("/v1/mcp".count)) + "/v1/items/mcp"
        }

        /// The tools batch the same approval signs (`POST /v1/connections/batch`), held to the step: each connection is one of
        /// the step's tools (its `name` the tool's), connected as Coach's own control server at this app's tafs cloud (`url` and
        /// `audience` both `mcp`, `control: true`, `mode: verify`), with only the keys tafs cloud writes (`read_only` and
        /// `replace` only as true). The four item tools alone are connected at the items server instead (`itemsURL`, url =
        /// audience), with `idempotency_argument: "tafs_op"`, and `read_only` on the two reads only; any other tool there, or an
        /// item tool at Coach's server, is a mismatch. Anything else, a tool twice, or an empty batch is a mismatch, and nothing
        /// is signed.
        static func batchMatches(step: CoachTools.Step, batch: Data, mcp: String) -> Bool {
            let tools = Set(step.groups.flatMap { $0.tools.compactMap { $0.tool?.lowercased() } })
            guard !tools.isEmpty, !mcp.isEmpty,
                  let body = (try? JSONSerialization.jsonObject(with: batch)) as? [String: Any], Set(body.keys) == ["connections"],
                  let connections = body["connections"] as? [Any], !connections.isEmpty else { return false }
            var seen = Set<String>()
            for item in connections {
                // A connection is known by its `name`, the tool's name in the step. Coach's tools are their own `tool` at Coach's
                // server; an item tool's `tool` is its name without "tafs_", at the items server.
                guard let c = item as? [String: Any], Set(c.keys).isSubset(of: connectionKeys),
                      let named = c["name"] as? String, let tool = c["tool"] as? String, tools.contains(named.lowercased()),
                      seen.insert(named.lowercased()).inserted,
                      c["mode"] as? String == "verify", flag(c["control"]) == true,
                      let op = c["idempotency_argument"] as? String, !op.isEmpty else { return false }
                let name = named.lowercased()
                if itemTools.contains(name) {
                    // Written exactly as tafs cloud writes it, as Android checks: an item tool in other letters is a mismatch.
                    guard named == name, tool == String(named.dropFirst("tafs_".count)), let items = itemsURL(mcp: mcp),
                          c["url"] as? String == items, c["audience"] as? String == items,
                          op == "tafs_op", (flag(c["read_only"]) == true) == itemReads.contains(name) else { return false }
                } else {
                    guard tool == named, c["url"] as? String == mcp, c["audience"] as? String == mcp else { return false }
                }
                for key in ["read_only", "replace"] where c[key] != nil {
                    guard flag(c[key]) == true else { return false }
                }
            }
            return true
        }

        /// A JSON boolean as it came, never a number read as one.
        private static func flag(_ value: Any?) -> Bool? {
            guard let n = value as? NSNumber, CFGetTypeID(n) == CFBooleanGetTypeID() else { return nil }
            return n.boolValue
        }

        /// What the step shows as signed by this draft, one entry per tool (those `in_draft`, or every one from a tafs cloud
        /// that doesn't mark them); nil when such a tool doesn't say all of it, or a tool is listed twice.
        static func shown(_ step: CoachTools.Step) -> Set<Signed>? {
            var out = Set<Signed>()
            var tools = Set<String>()
            for group in step.groups {
                for t in group.tools where t.inDraft != false {
                    guard let tool = t.tool, !tool.isEmpty, let card = t.card, !card.isEmpty, let limit = t.limit, limit >= 0, let asks = t.asks,
                          tools.insert(tool.lowercased()).inserted else { return nil }
                    out.insert(Signed(card: card, tool: tool.lowercased(), limit: limit, asks: asks))
                }
            }
            return out
        }

        /// What the draft signs, one entry per Card and action; nil when anything on it is outside the allowlist.
        static func signed(_ draft: Data, agent: String) -> Set<Signed>? {
            guard let body = (try? JSONSerialization.jsonObject(with: draft)) as? [String: Any],
                  let cards = body["cards"] as? [Any], !cards.isEmpty else { return nil }
            let owner = (body["agent_id"] as? String) ?? agent
            guard !owner.isEmpty, agent.isEmpty || owner == agent else { return nil }
            var out = Set<Signed>()
            var ids = Set<String>()
            var actions = Set<String>()
            for item in cards {
                guard let card = item as? [String: Any], Set(card.keys).isSubset(of: cardKeys),
                      let id = card["id"] as? String, !id.isEmpty, ids.insert(id).inserted,
                      card["subject"] as? String == owner, card["domain"] as? String == "gateway",
                      let onExceed = card["on_exceed"] as? String, onExceed == "owner" || onExceed == "refuse" else { return nil }
                if card["hold_expiry"] != nil {
                    guard onExceed == "owner", card["hold_expiry"] is String else { return nil }
                }
                guard let aggregates = card["aggregates"] as? [Any], aggregates.count == 1,
                      let aggregate = aggregates[0] as? [String: Any], Set(aggregate.keys) == aggregateKeys,
                      aggregate["quantity"] as? String == "count", aggregate["window"] as? String == "calendar_day",
                      let limit = (aggregate["limit"] as? NSNumber).flatMap({ CFGetTypeID($0) == CFBooleanGetTypeID() ? nil : $0 }),
                      limit.doubleValue == limit.doubleValue.rounded(), limit.intValue >= 0 else { return nil }
                guard let grants = card["grants"] as? [Any], !grants.isEmpty else { return nil }
                for g in grants {
                    guard let grant = g as? [String: Any], Set(grant.keys) == ["action"],
                          let action = grant["action"] as? String, !action.isEmpty, actions.insert(action.lowercased()).inserted else { return nil }
                    out.insert(Signed(card: id, tool: action.lowercased(), limit: limit.intValue, asks: onExceed == "owner"))
                }
            }
            return out
        }
    }

    /// Coach's tools as tafs cloud reads them from KIFF (`GET /v1/setup`'s `tools`,
    /// docs/coach.md): `given`, `to_give`, `taken` or `unknown`. With `to_give`, what the phone
    /// signs and sends exactly as it came: the batch of connections, then Coach's Cards' draft;
    /// and the words of the step that asks for them. The phone builds none of it.
    struct CoachTools: Equatable {
        /// The batch for KIFF's `POST /v1/connections/batch`, its bytes as tafs cloud wrote
        /// them, and a line per tool.
        struct Connect: Equatable {
            let body: Data
            var lines: [String] = []
        }
        /// Coach's Cards' draft for `POST /v1/me/agent-drafts`, its bytes as tafs cloud wrote
        /// them, with KIFF's own words for each Card.
        struct CardDraft: Equatable {
            struct Words: Equatable {
                var title = ""
                var lines: [String] = []
            }
            let body: Data
            var cardTitle: String? = nil
            var cards: [Words] = []
        }
        /// The step's words, every one tafs cloud's, in the person's language.
        struct Step: Decodable, Equatable {
            struct Tool: Decodable, Equatable {
                var name = ""
                var does = ""
                var why = ""
                /// What its Card signs, as data (docs/coach.md, "Coach's tools step"): the action, its Card's id, the Card's
                /// count a day, and whether past it the call waits for the person. Nil from a tafs cloud that doesn't send them.
                var tool: String? = nil
                var card: String? = nil
                var limit: Int? = nil
                var asks: Bool? = nil
                /// Whether its Card is in the draft this same answer carries to sign: every one on a first start, only the
                /// missing ones later. Nil from a tafs cloud that doesn't say.
                var inDraft: Bool? = nil
                init(name: String, does: String = "", why: String = "", tool: String? = nil, card: String? = nil, limit: Int? = nil, asks: Bool? = nil, inDraft: Bool? = nil) {
                    self.name = name; self.does = does; self.why = why; self.tool = tool; self.card = card; self.limit = limit; self.asks = asks; self.inDraft = inDraft
                }
                init(from decoder: Decoder) throws {
                    let c = try decoder.container(keyedBy: CodingKeys.self)
                    name = Step.text(c, .name); does = Step.text(c, .does); why = Step.text(c, .why)
                    tool = (try? c.decodeIfPresent(String.self, forKey: .tool)) ?? nil
                    card = (try? c.decodeIfPresent(String.self, forKey: .card)) ?? nil
                    limit = (try? c.decodeIfPresent(Int.self, forKey: .limit)) ?? nil
                    asks = (try? c.decodeIfPresent(Bool.self, forKey: .asks)) ?? nil
                    inDraft = (try? c.decodeIfPresent(Bool.self, forKey: .inDraft)) ?? nil
                }
                enum CodingKeys: String, CodingKey { case name, does, why, tool, card, limit, asks, inDraft = "in_draft" }
            }
            struct Group: Decodable, Equatable {
                var name = ""
                var line = ""
                var tools: [Tool] = []
                init(from decoder: Decoder) throws {
                    let c = try decoder.container(keyedBy: CodingKeys.self)
                    name = Step.text(c, .name); line = Step.text(c, .line)
                    // A tool with no name the app can read is left out.
                    tools = ((try? c.decodeIfPresent([LenientItem<Tool>].self, forKey: .tools)) ?? nil)?.compactMap(\.value).filter { !$0.name.isEmpty } ?? []
                }
                enum CodingKeys: String, CodingKey { case name, line, tools }
            }
            var title = ""
            var intro = ""
            var groups: [Group] = []
            var details = ""
            var ask = ""
            var give = ""
            var notNow = ""
            var row = ""
            /// What to say when Give went but nothing was connected (tafs cloud still asks for the same batch); empty from a
            /// tafs cloud that doesn't send it, when the app's own `coach.tools_not_given` is said.
            var notConnected = ""
            enum CodingKeys: String, CodingKey { case title, intro, groups, details, ask, give, notNow = "not_now", row, notConnected = "not_connected" }

            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                title = Self.text(c, .title); intro = Self.text(c, .intro); details = Self.text(c, .details)
                ask = Self.text(c, .ask); give = Self.text(c, .give); notNow = Self.text(c, .notNow); row = Self.text(c, .row)
                notConnected = Self.text(c, .notConnected)
                groups = ((try? c.decodeIfPresent([LenientItem<Group>].self, forKey: .groups)) ?? nil)?.compactMap(\.value) ?? []
            }

            /// A line as written, or none where it's missing or isn't text.
            fileprivate static func text<K: CodingKey>(_ c: KeyedDecodingContainer<K>, _ k: K) -> String {
                ((try? c.decodeIfPresent(String.self, forKey: k)) ?? nil) ?? ""
            }
        }
        /// Coach's missing tools and Cards as one pair to sign once (`tools.requests`), for a Coach
        /// that exists; nil from a tafs cloud that sends the steps alone.
        var together: CoachStart? = nil
        var state = "unknown"
        /// With `taken`: the name a vendor's tool holds.
        var taken: String? = nil
        var connect: Connect? = nil
        var card: CardDraft? = nil
        var step: Step? = nil
        /// Coach talks first (`talks_first`): while its tools are to give, its message box stays open. Only on this read,
        /// never on a start the app remembers.
        var talksFirst = false

        var toGive: Bool { state == "to_give" }
        var given: Bool { state == "given" }

        /// The Cards' draft this read asks to sign: on its own (`card`), or in the pair (`together`).
        var draftBody: Data? { card?.body ?? together?.draft?.body }

        /// Shown = signed for a later approval of Coach's Cards: when tafs cloud marks which tools this draft carries
        /// (`in_draft`), those must be exactly what the draft signs (`CardStepCheck`). True with no draft to sign, and from a
        /// tafs cloud that doesn't mark them, where KIFF's own words are what's shown as signed.
        var draftSigns: Bool {
            guard let draftBody else { return true }
            guard let step, marksDraft else { return true }
            return CardStepCheck.matches(step: step, draft: draftBody, agent: "")
        }

        /// tafs cloud says which tools a draft carries (`in_draft`): the step's data is there to compare with.
        var marksDraft: Bool { step?.groups.contains(where: { $0.tools.contains { $0.inDraft != nil } }) == true }

        /// The tools batch this read asks to sign (on its own, or in the pair), held to the step as the first start's is
        /// (`CardStepCheck.batchMatches`), once tafs cloud marks the step's data. True with no batch, and from a tafs cloud
        /// that doesn't mark it.
        func batchSigns(mcp: String) -> Bool {
            guard let batch = connect?.body ?? together?.connect?.body else { return true }
            guard let step, marksDraft else { return true }
            return CardStepCheck.batchMatches(step: step, batch: batch, mcp: mcp)
        }

        /// Read from `GET /v1/setup`'s answer; nil from a tafs cloud that sends no `tools`.
        /// The bodies are kept as their own bytes: they're signed and sent as they came.
        static func read(_ response: Data) -> CoachTools? {
            guard let raw = RawJSON.value(of: "tools", in: response),
                  let fields = (try? JSONSerialization.jsonObject(with: raw)) as? [String: Any] else { return nil }
            var tools = CoachTools()
            tools.state = fields["state"] as? String ?? "unknown"
            tools.taken = fields["taken"] as? String
            tools.talksFirst = TafsCloud.isTrue(fields["talks_first"])
            if let connect = RawJSON.value(of: "connect", in: raw), let body = RawJSON.value(of: "body", in: connect) {
                let lines = ((fields["connect"] as? [String: Any])?["lines"] as? [Any])?.compactMap { $0 as? String } ?? []
                tools.connect = Connect(body: body, lines: lines)
            }
            if let card = RawJSON.value(of: "card", in: raw), let body = RawJSON.value(of: "body", in: card) {
                let said = fields["card"] as? [String: Any]
                let cards: [CardDraft.Words] = (said?["cards"] as? [Any] ?? []).compactMap { item in
                    guard let c = item as? [String: Any] else { return nil }
                    let title = (c["title"] as? String) ?? (c["card_title"] as? String) ?? (c["label"] as? String)
                    let lines = (c["lines"] as? [Any])?.compactMap { $0 as? String } ?? []
                    // A Card the app can't read is left out.
                    if title == nil && lines.isEmpty { return nil }
                    return CardDraft.Words(title: title ?? "", lines: lines)
                }
                tools.card = CardDraft(body: body, cardTitle: said?["card_title"] as? String, cards: cards)
            }
            if let step = RawJSON.value(of: "coach_tools_step", in: raw) {
                tools.step = try? JSONDecoder().decode(Step.self, from: step)
            }
            // A Coach that exists, with tools and Cards missing: the pair, signed once, as a first
            // start's (kiff/tafs#881). Only one the phone may sign, with KIFF's words for the Cards.
            if fields["requests"] != nil, let pair = CoachStart.parse(raw), pair.together, pair.startable {
                tools.together = pair
                if tools.card == nil, let draft = pair.draft {
                    tools.card = CardDraft(body: draft.body, cardTitle: draft.cardTitle, cards: draft.cards)
                }
            }
            return tools
        }
    }

    /// Starts the account's Setup from a confirmed no-tools KIFF draft.
    /// tafs cloud claims its key with the claim secret, as for a taf.
    func startSetup(draftID: String, claimSecret: String) async throws -> CloudTaf {
        struct Body: Encodable {
            let draftID: String, claimSecret: String
            enum CodingKeys: String, CodingKey { case draftID = "draft_id", claimSecret = "claim_secret" }
        }
        struct Response: Decodable { let setup: CloudTaf }
        let r: Response = try await send("POST", "/v1/setup", body: Body(draftID: draftID, claimSecret: claimSecret))
        return r.setup
    }

    /// Setup's thread: its messages and the components it showed. With `session`, that
    /// one chat only (kiff/tafs#73).
    /// `proof` is this phone's signed read of its connections and `can` the steps it signs beyond connect
    /// and cards: with both, tafs cloud marks each approval card still waiting with what its fingerprint
    /// will sign (`signs`, docs/secure-connection.md). Without, the cards come as before.
    func setupThread(_ id: String, session: String? = nil, proof: String? = nil, can: [String] = []) async throws -> SetupThread {
        struct Working: Decodable { let session: String }
        /// One the app can't read is left out, never the thread with it.
        struct LenientLine: Decodable {
            let line: CoachLine?
            init(from decoder: Decoder) throws { line = try? CoachLine(from: decoder) }
        }
        let path = "/v1/tafs/\(escaped(id))/conversation" + (session.map { "/\(escaped($0))" } ?? "")
            + (proof != nil && !can.isEmpty ? "?can=" + can.joined(separator: ",") : "")
        return try Self.setupThread(decoding: try await sendData("GET", path, body: Optional<[String: String]>.none,
                                                                 headers: proof.map { ["Planque-Device-Signature": $0] } ?? [:]))
    }

    /// Setup's thread from tafs cloud's answer: its messages, its cards, and the drives that ended in it
    /// (`items` of type `drive`, docs/drive.md). Anything the app can't read is left out, never the thread.
    static func setupThread(decoding data: Data) throws -> SetupThread {
        struct Working: Decodable { let session: String; let run: String? }
        /// Steering the app can't read is left out, never the thread with it.
        struct LenientSteering: Decodable {
            let steering: Steering?
            init(from decoder: Decoder) throws { steering = try? Steering(from: decoder) }
        }
        /// One the app can't read is left out, never the thread with it.
        struct LenientLine: Decodable {
            let line: CoachLine?
            init(from decoder: Decoder) throws { line = try? CoachLine(from: decoder) }
        }
        /// Only a drive's end, of the thread's items: the rest the app reads from messages and components.
        struct LenientDrive: Decodable {
            let drive: DriveRecap?
            enum CodingKeys: String, CodingKey { case type, drive }
            init(from decoder: Decoder) throws {
                let c = try? decoder.container(keyedBy: CodingKeys.self)
                drive = (try? c?.decode(String.self, forKey: .type)) == "drive" ? (try? c?.decode(DriveRecap.self, forKey: .drive)) : nil
            }
        }
        struct Response: Decodable {
            let messages: ChatMessage.Drawn; let components: [LenientShown]?; let working: Working?; let coachLines: [LenientLine]?
            let items: [LenientDrive]?; let steering: LenientSteering?
            /// One with no words, or of another shape, is no line, never the thread with it.
            let failed: RunFailed.Lenient?
            enum CodingKeys: String, CodingKey { case messages, components, working, items, steering, failed, coachLines = "coach_lines" }
        }
        let r = try KIFFClient.decoder.decode(Response.self, from: data)
        return SetupThread(messages: r.messages.list, components: SetupThread.fold((r.components ?? []).compactMap(\.shown)),
                           working: r.working?.session, coachLines: (r.coachLines ?? []).compactMap(\.line),
                           drives: (r.items ?? []).compactMap(\.drive), workingRun: r.working?.run, steering: r.steering?.steering,
                           failed: r.failed?.failed)
    }

    /// How a task Coach handed a taf went (kiff/tafs#206), shown in Coach's chat until
    /// Coach reads it on its next turn.
    struct CoachLine: Decodable, Equatable, Identifiable {
        let at: Date
        let taf: String
        let said: String
        /// Kept while the owner was away (kiff/tafs#210): shown in "While you were away".
        var away: Bool?
        var id: String { "\(at.timeIntervalSince1970)|\(taf)|\(said)" }
    }

    /// Stops what the agent is doing in `session`: its latest run is cancelled.
    func stop(_ id: String, session: String) async throws {
        struct Response: Decodable { let stopped: Bool }
        let _: Response = try await send("POST", "/v1/tafs/\(escaped(id))/stop", body: ["session": session])
    }

    // MARK: Memory

    /// One thing a taf remembers: a note it keeps between its runs and chats.
    struct Note: Decodable, Equatable, Identifiable {
        let id: String
        let path: String
        let content: String
        let updatedAt: Date

        enum CodingKeys: String, CodingKey { case id, path, content, updatedAt = "updated_at" }

        /// The note's name, from its path: "/customers/acme.md" reads "customers · acme".
        var title: String {
            path.split(separator: "/").map { $0.replacingOccurrences(of: ".md", with: "").replacingOccurrences(of: "-", with: " ") }
                .joined(separator: " · ")
        }
    }

    /// What one of the taf's calls through KIFF acted on (kiff/tafs#167): KIFF's key for
    /// the call and the value of the argument its Card scopes on, kept 30 days.
    struct CallRef: Decodable, Equatable {
        let invocation: String
        let value: String
    }

    /// What the taf's calls through KIFF acted on, as its runs kept them.
    func calls(_ id: String) async throws -> [CallRef] {
        struct Response: Decodable { let calls: [CallRef] }
        let r: Response = try await send("GET", "/v1/tafs/\(escaped(id))/calls")
        return r.calls
    }

    /// What the taf remembers, newest first.
    func memory(_ id: String, all: Bool = false) async throws -> [Note] {
        struct Response: Decodable { let notes: [Note] }
        let r: Response = try await send("GET", "/v1/tafs/\(escaped(id))/memory" + (all ? "?all=true" : ""))
        return r.notes
    }

    /// Forgets one note: the taf won't see it on its next run or chat.
    func forget(_ id: String, note: String) async throws {
        struct Response: Decodable { let forgotten: String }
        let _: Response = try await send("DELETE", "/v1/tafs/\(escaped(id))/memory/\(escaped(note))")
    }

    // MARK: Versions

    /// One version of a taf (kiff/tafs#107), kept like an app build: any one can be live,
    /// forward or back.
    struct Version: Decodable, Equatable, Identifiable {
        let n: Int
        /// What changed, in plain words.
        let note: String?
        /// Who made it: the owner's subject, or "setup".
        let by: String?
        /// Who made it, in tafs cloud's words ("By Coach mode", "By you"); none for one
        /// kiff/agents wrote itself (the first, or an Upgrade's).
        var byWords: String? = nil
        let created: Date
        let live: Bool
        /// The KIFF draft whose confirmation brings this version's Card revision, while it
        /// isn't confirmed; nil: the taf's current Cards.
        let draft: String?
        /// Its trials that ended, oldest first (kiff/tafs#173).
        var trials: [TrialSummary]? = nil
        /// Its person said no to it (Decline on its card, or to Coach): it takes no yes any more, and `declinedWords` says so, in
        /// tafs cloud's words (contracts/taf-versions-declined.json).
        var declined: Bool? = nil
        var declinedWords: String? = nil
        var id: Int { n }
        enum CodingKeys: String, CodingKey { case n, note, by, created, live, draft, trials, declined, byWords = "by_words", declinedWords = "declined_words" }
    }

    /// A switch to version n under way (kiff/tafs#107): nothing of the taf runs until it
    /// ends, with that version live, or is dropped.
    struct Switching: Decodable, Equatable {
        let n: Int
        /// The KIFF draft whose confirmation it waits for.
        let draft: String?
        let at: Date
        /// The tasks the switch stopped because they waited on the owner's answer (their held calls withdrawn, their messages never
        /// ran), and tafs cloud's words for it: from the switch's answer, never from the version state. Empty when nothing was stopped.
        var stopped: [StoppedRun] = []
        var stoppedWords: String? = nil
        /// Where the version's check moves as it goes live (`check_moved`), from the switch's answer: shown before Face ID
        /// and carried back with the install. Nil when tafs cloud named none.
        var checkMoved: CheckMoved? = nil
        /// What the version changes and whether a plain tap installs it (`change`), from the switch's answer. Nil when
        /// tafs cloud sent none or a shape it can't read: then the install asks Face ID, as before.
        var change: VersionChange? = nil
        enum CodingKeys: String, CodingKey { case n, draft, at }
    }

    /// What a version changes against the live one, as tafs cloud worked it out for the switch (docs/api.md, the switch's
    /// `change`): `words` (only its instructions), `narrow` (a Card draft KIFF confirms in a window: it widens nothing in
    /// force) or `widen` (anything else, a definition it couldn't read included), what differs (`changed`), and whether a
    /// plain tap installs it (`confirm`, `tap` or `fingerprint`). tafs cloud works it out again when the version goes live
    /// and refuses an unsigned install it wouldn't allow, so this decides only what the phone asks first.
    struct VersionChange: Decodable, Equatable {
        let kind: String
        let changed: [String]
        let confirm: String

        init(kind: String, changed: [String] = [], confirm: String) {
            self.kind = kind; self.changed = changed; self.confirm = confirm
        }

        enum CodingKeys: String, CodingKey { case kind, changed, confirm }
        /// Read leniently: a kind or confirm missing or of another type reads as `widen` and `fingerprint`, so an answer
        /// the phone can't read never installs on a tap.
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            kind = (try? c.decode(String.self, forKey: .kind)) ?? "widen"
            changed = (try? c.decode([String].self, forKey: .changed)) ?? []
            confirm = (try? c.decode(String.self, forKey: .confirm)) ?? "fingerprint"
        }

        /// A plain tap installs it: tafs cloud said `tap`, for a kind that widens nothing. A `tap` on `widen`, or on a kind
        /// the phone doesn't know, asks Face ID all the same.
        var installsOnTap: Bool { confirm == "tap" && (kind == "words" || kind == "narrow") }
    }

    /// A run a switch stopped while it waited on the owner's answer.
    struct StoppedRun: Decodable, Equatable {
        let run: String
        let session: String
    }

    /// The taf's versions, oldest first, the live one marked, and a switch under way.
    struct VersionState: Decodable, Equatable {
        let versions: [Version]
        let switching: Switching?
    }

    /// The taf's versions and a switch under way, which tafs cloud settles first: ended
    /// once KIFF has its Card, dropped once its draft never will be.
    func versionState(_ id: String) async throws -> VersionState {
        try await send("GET", "/v1/tafs/\(escaped(id))/versions")
    }

    /// The taf's versions, oldest first, the live one marked.
    func versions(_ id: String) async throws -> [Version] {
        try await versionState(id).versions
    }

    /// Begins the switch to version n: from then on nothing of the taf runs until it ends.
    /// Refused (409) while a run of the taf is going or waiting on the owner.
    /// tafs cloud prepares the Card draft it waits for (kiff/tafs#122): the version's own,
    /// drafted again (`redraft`, or once it expired), a restore of the Cards it ran under
    /// when going back, or none.
    func beginSwitch(_ id: String, version n: Int, redraft: Bool = false, stopBlocking: Bool = false) async throws -> Switching {
        struct Body: Encodable {
            let redraft: Bool
            let stopBlocking: Bool
            enum CodingKeys: String, CodingKey { case redraft, stopBlocking = "stop_blocking" }
        }
        struct Response: Decodable {
            let switching: Switching; let stopped: [StoppedRun]?; let words: String?
            let checkMoved: LenientItem<CheckMovedSent>?
            let change: LenientItem<VersionChange>?
            enum CodingKeys: String, CodingKey { case switching, stopped, words, checkMoved = "check_moved", change }
        }
        let r: Response = try await send("POST", "/v1/tafs/\(escaped(id))/versions/\(n)/switch", body: Body(redraft: redraft, stopBlocking: stopBlocking))
        var switching = r.switching
        switching.stopped = r.stopped ?? []
        switching.stoppedWords = r.stopped?.isEmpty == false ? r.words : nil
        switching.checkMoved = r.checkMoved?.value?.value
        switching.change = r.change?.value
        return switching
    }

    /// Drops the switch under way while its Card isn't confirmed; once it is, tafs cloud
    /// ends it instead. True when one was dropped.
    @discardableResult
    func cancelSwitch(_ id: String) async throws -> Bool {
        struct Response: Decodable { let cancelled: Bool }
        let r: Response = try await send("DELETE", "/v1/tafs/\(escaped(id))/switching")
        return r.cancelled
    }

    /// Makes version n live. tafs cloud refuses (409) while its Card revision isn't confirmed.
    func makeLive(_ id: String, version n: Int) async throws {
        struct Response: Decodable { let live: Int }
        let _: Response = try await send("POST", "/v1/tafs/\(escaped(id))/versions/\(n)/live")
    }

    // MARK: Trying a version (kiff/tafs#173)

    /// The taf's open trial: the owner chats with version n under its own trial Card,
    /// while the live version keeps its schedule, Card and budget. One per taf.
    struct OpenTrial: Decodable, Equatable {
        let id: String
        let n: Int
        /// The KIFF draft trying as its Card; "" for a trial with no Card of its own (`isCardless`).
        let draft: String
        /// Its chat, opened with the trial.
        let session: String?
        let started: Date
        /// When the owner last wrote in it: unused for 7 days, it ends.
        let used: Date
        /// Its guidance, as tafs cloud words it (kiff/tafs#247): a badge ("Trial"), a title
        /// ("Trying version 2"), what the version changes, the task to try it with, and
        /// when it ends unused. Absent from an older tafs cloud.
        var label: String? = nil
        var title: String? = nil
        var changed: String? = nil
        var `try`: String? = nil
        var ends: Date? = nil
        /// A trial with no Card of its own (a taf that works only from its doors, docs/api.md): KIFF refuses every
        /// action it tries and nothing is sent. Its Install is `…/live`'s for a version with no Card draft, and Go back
        /// ends nothing in KIFF.
        var cardless: Bool? = nil
        /// tafs cloud's lines for a trial with no Card, in the person's language: the app writes none of its own.
        var words: [String]? = nil

        /// No Card of its own: as tafs cloud says, or as its empty draft shows.
        var isCardless: Bool { cardless == true || draft.isEmpty }
    }

    /// What a version keeps of a trial once it ended: when, how, and KIFF's counts.
    struct TrialSummary: Decodable, Equatable {
        let started: Date
        let ended: Date
        /// installed, back, idle or replaced.
        let why: String
        let calls: Int
        let held: Int
        let refused: Int
    }

    /// Opens the trial of version n, once KIFF has `draft` trying. 409 before that.
    /// With no `draft`, a trial with no Card of its own, which tafs cloud works out again as it opens it.
    func openTrial(_ id: String, version n: Int, draft: String?) async throws -> OpenTrial {
        struct Body: Encodable { let n: Int; let draft: String? }   // nil: the key is left out
        struct Response: Decodable { let trial: OpenTrial }
        let r: Response = try await send("PUT", "/v1/tafs/\(escaped(id))/trial", body: Body(n: n, draft: draft))
        return r.trial
    }

    /// The taf's open trial; nil when it has none.
    func openTrial(_ id: String) async throws -> OpenTrial? {
        struct Response: Decodable { let trial: OpenTrial? }
        let r: Response = try await send("GET", "/v1/tafs/\(escaped(id))/trial")
        return r.trial
    }

    /// One message to the trial: a turn of the version being tried, in its own chat.
    /// Returns its session and run.
    func trialMessage(_ id: String, text: String) async throws -> (session: String, run: String) {
        struct Response: Decodable { let session: String; let run: String }
        let r: Response = try await send("POST", "/v1/tafs/\(escaped(id))/trial/messages", body: ["text": text])
        return (r.session, r.run)
    }

    /// The trial's chat, read as a taf's thread is.
    func trialConversation(_ id: String) async throws -> Thread {
        try await thread("/v1/tafs/\(escaped(id))/trial/conversation")
    }

    /// Install: once the phone confirmed the trial's draft live in KIFF, that version goes
    /// live and the trial ends. 409 while KIFF hasn't confirmed it.
    func installTrial(_ id: String) async throws -> TrialSummary {
        struct Response: Decodable { let live: Int; let ended: TrialSummary }
        let r: Response = try await send("POST", "/v1/tafs/\(escaped(id))/trial/install")
        return r.ended
    }

    /// Go back: KIFF ends the trial Cards, the trial's chat is deleted, and the live version
    /// stays as it was.
    func endTrial(_ id: String) async throws -> TrialSummary {
        struct Response: Decodable { let ended: TrialSummary }
        let r: Response = try await send("DELETE", "/v1/tafs/\(escaped(id))/trial")
        return r.ended
    }

    // MARK: Alerts

    /// Where KIFF posts the account's held calls, for tafs cloud to push to its phones.
    var alertsURL: URL { URL(string: "/v1/kiff/alerts", relativeTo: baseURL)!.absoluteURL }

    /// What tafs cloud says after a phone registers: whether this person's phones are alerted
    /// (they may answer held calls), and whether tafs cloud holds a KIFF secret for the account.
    struct PushStatus: Decodable, Equatable {
        let answers: Bool
        let alerts: Bool
    }

    /// This phone gets the account's alerts at `deviceToken`. With `target`, also hands over
    /// the KIFF target's signing secret, which checks KIFF's deliveries. `sound` false: this
    /// phone's alerts arrive quietly, with no sound or banner.
    /// `alerts: false` registers this phone for background pushes only (a phone that serves a watch with alerts off): tafs
    /// cloud sends it every silent change and never a visible alert, and it takes no alert target.
    func registerPush(deviceToken: String, environment: String, sound: Bool = true, target: KIFFClient.AlertTarget? = nil, kinds: [String: Bool]? = nil,
                      alerts: Bool? = nil) async throws -> PushStatus {
        struct Target: Encodable {
            let id: String, signingSecret: String
            enum CodingKeys: String, CodingKey { case id, signingSecret = "signing_secret" }
        }
        struct Body: Encodable {
            let deviceToken: String, environment: String, sound: Bool, alertTarget: Target?
            let kinds: [String: Bool]?
            let alerts: Bool?
            enum CodingKeys: String, CodingKey { case environment, sound, kinds, alerts, deviceToken = "device_token", alertTarget = "alert_target" }
        }
        return try await send("POST", "/v1/push", body: Body(
            deviceToken: deviceToken, environment: environment, sound: sound,
            alertTarget: target.map { Target(id: $0.id, signingSecret: $0.signingSecret) }, kinds: kinds, alerts: alerts))
    }

    /// Whether tafs cloud holds KIFF's alert secret for the account (kiff/tafs#206).
    func alertsKept() async throws -> Bool {
        struct Response: Decodable { let alerts: Bool }
        let r: Response = try await send("GET", "/v1/alerts")
        return r.alerts
    }

    /// Hands over KIFF's alert target for the account, with no phone's alerts (kiff/tafs#206):
    /// a paused run then hears the owner's answer whether or not a phone turned alerts on.
    func keepAlerts(_ target: KIFFClient.AlertTarget) async throws {
        struct Target: Encodable {
            let id: String, signingSecret: String
            enum CodingKeys: String, CodingKey { case id, signingSecret = "signing_secret" }
        }
        struct Body: Encodable {
            let alertTarget: Target
            enum CodingKeys: String, CodingKey { case alertTarget = "alert_target" }
        }
        struct Response: Decodable { let alerts: Bool }
        let _: Response = try await send("POST", "/v1/alerts", body: Body(alertTarget: Target(id: target.id, signingSecret: target.signingSecret)))
    }

    /// This phone stops getting the account's alerts.
    func unregisterPush(deviceToken: String) async throws {
        struct Response: Decodable { let removed: Bool }
        let _: Response = try await send("DELETE", "/v1/push/\(escaped(deviceToken))")
    }

    // MARK: Transport

    func escaped(_ s: String) -> String {
        s.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(CharacterSet(charactersIn: "/"))) ?? s
    }

    func send<T: Decodable>(_ method: String, _ path: String, headers: [String: String] = [:]) async throws -> T {
        try await send(method, path, body: Optional<[String: String]>.none, headers: headers)
    }

    func send<T: Decodable, B: Encodable>(_ method: String, _ path: String, body: B?, headers: [String: String] = [:],
                                          timeout: TimeInterval = 70) async throws -> T {
        try KIFFClient.decoder.decode(T.self, from: await sendData(method, path, body: body, headers: headers, timeout: timeout))
    }

    /// Whether `url` is on `base`'s origin: the same scheme, host and port (a default port counted as written out).
    nonisolated static func sameOrigin(_ url: URL, as base: URL) -> Bool {
        let u = url.absoluteURL, b = base.absoluteURL
        func port(_ x: URL) -> Int? { x.port ?? (x.scheme?.lowercased() == "https" ? 443 : x.scheme?.lowercased() == "http" ? 80 : nil) }
        guard let us = u.scheme?.lowercased(), let uh = u.host?.lowercased(), !uh.isEmpty else { return false }
        return us == b.scheme?.lowercased() && uh == b.host?.lowercased() && port(u) == port(b)
    }

    /// The answer's body as tafs cloud sent it, for one kept as it is (the person's export).
    func sendData<B: Encodable>(_ method: String, _ path: String, body: B?, headers: [String: String] = [:],
                                timeout: TimeInterval = 70) async throws -> Data {
        guard let url = URL(string: path, relativeTo: baseURL) else { throw CloudError(status: 0, message: Words.Error.badPath) }
        // The session's token goes to tafs cloud only: a path that names another scheme, host or port (an absolute or
        // `//host` one, say, taken from an answer) is refused before any request, never sent with the token.
        guard Self.sameOrigin(url, as: baseURL) else { throw CloudError(status: 0, message: Words.Error.badPath) }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = timeout
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue(KIFFClient.acceptLanguageHeader, forHTTPHeaderField: "Accept-Language")
        request.setValue(Self.deviceTimeZone(), forHTTPHeaderField: Self.timeZoneHeader)
        request.setValue(Self.app(), forHTTPHeaderField: Self.appHeader)
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            // Bytes already encoded are sent as they are: a signed request's signature covers exactly them.
            request.httpBody = try (body as? KIFFClient.RawJSON)?.data ?? JSONEncoder().encode(body)
        }
        for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
        guard let token else { throw CloudError(status: 401, message: Words.Error.signInFirst) }
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")

        let (data, response) = try await session.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            // By its route and status only, for a drive's diagnostics (docs/drive.md).
            DriveDiagnostics.shared.failed(method: method, path: path, status: status)
            throw Self.refusal(status, data)
        }
        return data
    }
}

/// Equal when its values are, as the file-level `LenientItem` is, so a type that holds one (an approval's
/// `Ask`, with its key hint) keeps its own `Equatable`.
extension TafsCloud.LenientItem: Equatable where T: Equatable {}

extension TafsCloud.Halt {
    /// Read leniently in one place: a `sheet` that isn't whole is none, and never fails the halt's read. (In an extension,
    /// so the memberwise init `Halt.running` uses stays.)
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        state = try c.decode(State.self, forKey: .state)
        haltedAt = try c.decodeIfPresent(Date.self, forKey: .haltedAt)
        runtime = try c.decode(Bool.self, forKey: .runtime)
        kiff = try c.decode(Bool.self, forKey: .kiff)
        planque = try c.decode(Bool.self, forKey: .planque)
        account = try c.decode(Bool.self, forKey: .account)
        stopped = try c.decodeIfPresent(Int.self, forKey: .stopped)
        sheet = c.switchSheet(forKey: .sheet)
    }
}
