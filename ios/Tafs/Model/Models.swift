import Foundation

/// An amount as an integer, with what it means when that is known: a unit
/// (a currency code such as "EUR", or another unit) and its decimal places.
///
/// Without a unit it is a bare number and is shown as stored: the app never
/// guesses a currency or a scale, and never lets it read like money
/// ("30 000 (no currency)", kiff/tafs#309).
struct Money: Hashable, Comparable, Codable {
    var minor: Int64
    /// The declared unit; nil when there is none or it could not be read.
    var currency: String?
    /// Decimal places in `minor`: 2 means 2550 is 25.50.
    var scale: Int

    init(minor: Int64, currency: String?, scale: Int) {
        self.minor = minor
        self.currency = currency
        self.scale = currency == nil ? 0 : scale
    }

    /// A number with no declared unit.
    static func bare(_ value: Int64) -> Money { Money(minor: value, currency: nil, scale: 0) }
    static func usd(_ dollars: Double) -> Money { Money(minor: Int64((dollars * 100).rounded()), currency: "USD", scale: 2) }
    static func eur(_ euros: Double) -> Money { Money(minor: Int64((euros * 100).rounded()), currency: "EUR", scale: 2) }
    static let zero = Money.bare(0)

    var hasUnit: Bool { currency != nil }

    static func < (a: Money, b: Money) -> Bool { a.minor < b.minor }
    /// Adding to zero takes the other side's unit, so sums start from `.zero`.
    static func + (a: Money, b: Money) -> Money {
        let unit = a.minor == 0 && !a.hasUnit ? b : a
        return Money(minor: a.minor + b.minor, currency: unit.currency, scale: unit.scale)
    }

    /// The amount in whole units: 2550 at scale 2 is 25.5.
    var value: Decimal { Decimal(minor) / pow(Decimal(10), scale) }

    /// The amount as shown: with its unit, or saying it has none (kiff/tafs#309). An amount
    /// with no currency is the vendor's own number, often its smallest unit (cents), so it
    /// never stands alone where money would.
    var formatted: String { hasUnit ? figure : Words.Card.noCurrency(amount: "\(figure)") }

    /// The amount without the "no currency" note: for a figure whose words say it once.
    /// Written the way the app's language writes it, never the phone's region: "€2,000" in an
    /// English app on a German phone, not "€ 2.000". The currency
    /// keeps its own symbol and is never converted.
    var figure: String {
        guard let currency else { return Words.number(Int(minor)) }
        let f = NumberFormatter()
        f.locale = Words.locale
        let whole = minor % Self.power(scale) == 0
        if NSLocale.commonISOCurrencyCodes.contains(currency.uppercased()) {
            f.numberStyle = .currency
            f.currencyCode = currency.uppercased()
            f.minimumFractionDigits = whole ? 0 : scale
            f.maximumFractionDigits = whole ? 0 : scale
            return f.string(from: value as NSDecimalNumber) ?? "\(minor)"
        }
        f.numberStyle = .decimal
        f.minimumFractionDigits = whole ? 0 : scale
        f.maximumFractionDigits = whole ? 0 : scale
        return "\(f.string(from: value as NSDecimalNumber) ?? "\(minor)") \(currency)"
    }

    private static func power(_ n: Int) -> Int64 { (0..<max(n, 0)).reduce(1) { acc, _ in acc * 10 } }

    // Samples saved before units existed were all US cents.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let minor = try c.decode(Int64.self, forKey: .minor)
        let currency = try c.decodeIfPresent(String.self, forKey: .currency)
        let scale = try c.decodeIfPresent(Int.self, forKey: .scale) ?? (currency == nil ? 0 : 2)
        self.init(minor: minor, currency: currency, scale: scale)
    }
}

/// A Card's spending window: KIFF's own name for it (calendar_day, rolling_24h, rolling_1h, rolling_7d or
/// lifetime) and its words. KIFF's five are known here, exactly, in the app's own words, which come first: tafs cloud
/// speaks fewer languages than the app, so its words (English for an Arabic owner) are used only for a window the app
/// doesn't know. A window nobody names reads as it was sent, never as a day (a lifetime or hourly total read as daily
/// before).
struct Window: Hashable, Codable, Sendable {
    let raw: String
    /// tafs cloud's words for it, used only for a window the app doesn't know.
    private let sentEach: String?
    private let sentNow: String?
    /// Ends a limit: "a day", "in any hour", "in total". Read when shown, in the app's language at that moment.
    var label: String { Self.known[raw]?.each ?? sentEach ?? raw }
    /// The window's use so far: "today", "in the last hour", "so far".
    var current: String { Self.known[raw]?.now ?? sentNow ?? raw }

    static let day = Window("calendar_day")
    /// The sample's week ("€25,000 a week"), as on Android. KIFF's own week is rolling_7d.
    static let week = Window("week")

    /// Read each time, never kept: the app's language can change while it runs (Account › Language applies at once), and a
    /// table kept from the first read would stay in the language the app started in.
    private static var known: [String: (each: String, now: String)] { [
        "calendar_day": (Words.Card.Window.aDay, Words.Card.Window.today),
        "week": (Words.Card.Window.aWeek, Words.Card.Window.thisWeek),
        "rolling_24h": (Words.Card.Window.anyDay, Words.Card.Window.lastDay),
        "rolling_7d": (Words.Card.Window.anyWeek, Words.Card.Window.lastWeek),
        "rolling_1h": (Words.Card.Window.anyHour, Words.Card.Window.lastHour),
        "lifetime": (Words.Card.Window.inTotal, Words.Card.Window.soFar),
    ] }

    /// The window `raw`, in `words` when the server sent them.
    init(_ raw: String, each: String? = nil, now: String? = nil) {
        // "day" is how the app kept a window before it kept KIFF's own name.
        self.raw = raw == "day" ? "calendar_day" : raw
        sentEach = each
        sentNow = now
    }

    /// Ends an amount's total: "in total a day" for a day's, so a bare number reads apart from
    /// a count; any other window's words already say it ("in any hour", "in total").
    var sumLabel: String { raw == "calendar_day" ? Words.Card.Window.inTotalWindow(window: "\(label)") : label }

    init(from decoder: Decoder) throws {
        self.init(try decoder.singleValueContainer().decode(String.self))
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(raw)
    }
}

/// What happens to an action the Card does not allow.
enum Outside: String, Codable {
    case hold    // waits for the owner
    case refuse  // refused without asking
}

/// One line of a Card: the limits on one kind of action.
struct CardRule: Identifiable, Hashable, Codable {
    var id = UUID()
    var action: String          // "refund", "pay_invoice", "grant_access"
    var label: String           // "Refunds"
    var perAction: Money?       // up to, each
    var perWindow: Money?       // up to, per window
    var countPerWindow: Int?    // how many, per window
    var window: Window = .day
    var never = false           // never allowed, whatever the amount
    var alwaysAsk = false       // allowed only with the owner's answer
    var outside: Outside = .hold
    /// Answers the owner may give besides approve and refuse, when held.
    var nextSteps: [String] = []
    /// Of perWindow, the extra room KIFF says is active (given on a held call), the Card's own
    /// limit, and when the room ends, as KIFF says them: shown apart from the Card's own total,
    /// never worked out here (the 755 retest).
    var extraRoom: Money?
    var baseLimit: Money?
    var roomEnds: Date?

    /// The Card's own total for its window: KIFF's, without the extra room in it.
    var ownTotal: Money? {
        extraRoom != nil ? (baseLimit ?? perWindow) : perWindow
    }

    /// "+30 US$ extra room until 00:00", when KIFF says there is some: with its date when the
    /// room ends on a later day, as a week's or a month's does.
    var roomWords: String? {
        guard let extraRoom, baseLimit != nil else { return nil }
        return roomEnds.map { Words.Card.extraRoomUntil(extra: extraRoom.formatted, ends: $0.endsWords) } ?? Words.Card.extraRoom(extra: extraRoom.formatted, window: window.current)
    }

    var summary: String {
        if never { return Words.Card.Rule.never }
        if alwaysAsk { return Words.Card.Rule.alwaysAsks }
        var parts: [String] = []
        if outside == .hold {
            // Past a limit the call asks the owner, in the words KIFF's Cards use, the same on
            // both apps: "up to $40 each; more asks you first".
            if let perAction { parts.append(Words.Card.Rule.upToEach(amount: "\(perAction.formatted)")) }
            if let own = ownTotal { parts.append(Words.Card.asksYou(formatted: "\(own.formatted)", sumLabel: "\(window.sumLabel)")) }
            if let roomWords { parts.append(roomWords) }
            if let countPerWindow {
                parts.append(countPerWindow == 0 ? Words.Card.Held.eachCallAsks
                             : Words.Card.Rule.callsThenAsks(count: countPerWindow, window: window.label))
            }
            return parts.joined(separator: " · ")
        }
        if let perAction { parts.append(Words.Card.Rule.atMostEach(amount: "\(perAction.formatted)")) }
        // A bare total and a count read apart (kiff/tafs#94): "10 in total a day · 20 calls a day".
        if let own = ownTotal { parts.append(own.hasUnit ? "\(own.formatted) \(window.label)" : "\(own.formatted) \(window.sumLabel)") }
        if let roomWords { parts.append(roomWords) }
        if let countPerWindow { parts.append(Words.Card.callsWindow(count: countPerWindow, window: window.label)) }
        return parts.joined(separator: " · ")
    }
}

/// A Card's total for its window and what it has used: nil when KIFF couldn't read it,
/// never shown as zero.
struct CardTotal<Value: Hashable & Codable & Sendable>: Hashable, Codable, Sendable {
    var limit: Value
    var used: Value?
    var window: Window
    /// Of limit, the extra room KIFF says is active, the Card's own limit, and when the room
    /// ends; nil without any.
    var extra: Value? = nil
    var base: Value? = nil
    var roomEnds: Date? = nil
    /// What of its use is from calls the tool refused and still counts, in KIFF's words.
    var pending: String? = nil
    /// Why its amount has no currency, in KIFF's words: a tool the Card grants isn't
    /// connected any more.
    var unitWords: String? = nil
    /// What's left of `limit` this window, as KIFF says it (never below zero); nil where KIFF read no use. Drawn as served,
    /// never worked out from `limit` and `used`. A figure below zero breaks KIFF's word, so it reads as no figure ("use
    /// unavailable"), never "-€5 left"; one above the limit is drawn as served (extra room can take it there).
    var remaining: Value? = nil
}

/// One KIFF Card, drawn on its own (kiff/tafs#211): a taf can hold several, each with its
/// own limits and balance, and a test Card is kept apart from the live one.
/// One tool of a Card and how KIFF counts it, in KIFF's words.
struct CardCounted: Hashable, Codable {
    var tool: String
    var title: String
    var lines: [String]
}

struct TafCard: Identifiable, Hashable, Codable {
    var id: String
    /// Its own title from KIFF, else its main tool's.
    var title: String
    /// The environment KIFF scopes it to, as KIFF names it; empty for every environment.
    var environment = ""
    /// It covers what the taf does for real: production, or every environment.
    var live = true
    var active = true
    var expires: Date?
    var rules: [CardRule]
    /// Its money total, at the ceiling it has now.
    var total: CardTotal<Money>?
    /// Its count of calls.
    var calls: CardTotal<Int>?
    /// How this is counted (Card › How this is counted): for each tool it covers with a
    /// profile the owner approved, KIFF's words for it, as approved. Nil or empty: none.
    var counted: [CardCounted]?
    /// Its totals for each item apart, as tafs cloud says them ("1 call in any 7 days for each
    /// invoice id"): each item has its own count, so none shows a used or left. Nil: none.
    var eachItem: [String]? = nil
    /// The Card in force in KIFF's own words, as its owner signed it (its purchase rule included), when tafs cloud
    /// sends them: one block of lines for each KIFF Card it shows (a draft's several Cards stay apart), drawn as
    /// sent, in place of the app's own words for its limits. Nil or empty: none.
    var lines: [[String]]? = nil

    /// What of its totals' use is from calls the tool refused, in KIFF's words: they count
    /// until KIFF can confirm nothing moved (kiff-cloud's limit lines).
    var pending: [String] { [total?.pending, calls?.pending].compactMap { $0 } }

    /// Why its money total has no currency, in KIFF's words; nil when it has one, or KIFF
    /// can't tell.
    var unitWords: String? { total?.unitWords }

    /// Whether its totals are what the taf may do for real: live, and active.
    var countsForReal: Bool { live && active }

    /// The pill on the face: LIVE, or the environment it's scoped to ("TEST").
    /// The environment a Card is scoped to, when it isn't every one or production: nothing for
    /// a Card that acts for real, since "Live" read as live money beside a test-mode connection
    /// (the 870 test).
    var environmentLabel: String? { live || environment.isEmpty ? nil : environment.uppercased() }

    /// The face's big figure and the words under it: what's left of the money total, else of
    /// the calls. Use KIFF couldn't read shows the limit alone, never as zero left or used.
    var hero: (figure: String, words: String)? {
        if let t = total {
            // An amount with no currency says so once, after the words, and its figures stand
            // bare beside it: "30 000 left today of 30 000 · no currency" (kiff/tafs#309).
            let unitless = !t.limit.hasUnit
            let shown = { (m: Money) in unitless ? m.figure : m.formatted }
            let note = unitless ? Words.Card.Hero.noCurrencySuffix : ""
            // What's left is KIFF's own figure, in the limit's own unit; never the limit less the use.
            if let left = t.remaining, left.minor >= 0, left.currency == t.limit.currency, left.scale == t.limit.scale {
                // The Card's own total and the extra room apart, as KIFF says them (the 755 retest):
                // "of 300 US$ + 30 US$ extra room until 00:00".
                if let extra = t.extra, let own = t.base {
                    let until = t.roomEnds.map { Words.Card.untilEnds(ends: $0.endsWords) } ?? ""
                    return (shown(left), Words.Card.leftExtraRoom(current: "\(t.window.current)", own: "\(shown(own))", extra: "\(shown(extra))", until: "\(until)", note: "\(note)"))
                }
                return (shown(left), Words.Card.Hero.leftOfNote(window: "\(t.window.current)", limit: "\(shown(t.limit))", note: "\(note)"))
            }
            return (shown(t.limit), Words.Card.Hero.useUnavailableNote(label: "\(t.window.label)", note: "\(note)"))
        }
        if let c = calls {
            guard let left = c.remaining, left >= 0 else { return (Words.number(c.limit), Words.Card.Hero.callsUseUnavailable(window: "\(c.window.label)")) }
            return (Words.number(left), Words.Card.Hero.callsLeftOf(count: left, window: c.window.current, limit: Words.number(c.limit)))
        }
        return nil
    }

    /// The hero as one line, where the figure isn't drawn apart (a Card's row, its share line, VoiceOver): calls left
    /// in the line's own word order (`card.calls_left_line`: "28 calls left today of 40", "오늘 40회 중 28회 남음"),
    /// else the figure, then its words.
    var heroLine: String? {
        if total == nil, let c = calls, let left = c.remaining, left >= 0 {
            return Words.Card.callsLeftLine(count: left, window: c.window.current, limit: Words.number(c.limit))
        }
        return hero.map { "\($0.figure) \($0.words)" }
    }

    /// What's left, short enough for a Card's edge in the stack (kiff/tafs#236, item 9):
    /// "US$170 left", "998 calls left".
    var leftLine: String? {
        guard let hero else { return nil }
        if let t = total {
            let figure = t.limit.hasUnit ? hero.figure : Words.Card.noCurrency(amount: "\(hero.figure)")
            return hero.words.hasPrefix("left") ? Words.Card.figureLeft(figure: figure) : figure
        }
        if let c = calls, (c.remaining ?? -1) >= 0 { return Int(hero.figure).map { Words.Card.callsLeft(count: $0) } ?? Words.Card.figureLeft(figure: hero.figure) }
        return nil
    }

    /// The face's small lines under the figure: the main tool's limit for one call and what
    /// happens above it, then how many more tools the Card covers. A Card with no figure
    /// shows its first lines instead.
    var facts: [String] {
        var out: [String] = []
        if hero == nil {
            out = rules.prefix(2).map { "\($0.label.lowercased()) \($0.summary)" }
            if rules.count > 2 { out.append(Words.Card.more(count: rules.count - 2)) }
            return out
        }
        if let rule = rules.first(where: { $0.perAction != nil }), let each = rule.perAction {
            out.append(rule.outside == .hold ? Words.Card.Rule.upToEach(amount: "\(each.formatted)") : Words.Card.Rule.atMostEachRefusedAbove(amount: "\(each.formatted)"))
        }
        if rules.count > 1 { out.append(Words.Card.tools(count: rules.count)) }
        return out
    }

    /// One Card from a taf's lines as the app had them before KIFF's Cards came apart: a
    /// draft's, the sample's, or a list from an older tafs cloud.
    static func merged(id: String, title: String, rules: [CardRule], expires: Date?, active: Bool = true,
                       used: [String: Money] = [:], unknown: Set<String> = [], counted: [String: Int] = [:]) -> TafCard {
        var card = TafCard(id: id, title: title, active: active, expires: expires, rules: rules)
        if let rule = rules.first(where: { $0.perWindow != nil }), let limit = rule.perWindow {
            let read = used[rule.action] ?? (unknown.contains(rule.action) ? nil : Money(minor: 0, currency: limit.currency, scale: limit.scale))
            // No KIFF here (a draft, the sample, an older tafs cloud): what's left is this card's own, the one place it's
            // worked out.
            card.total = CardTotal(limit: limit, used: read, window: rule.window,
                                   remaining: read.map { Money(minor: max(0, limit.minor - $0.minor), currency: limit.currency, scale: limit.scale) })
        } else if let rule = rules.first(where: { $0.countPerWindow != nil }), let limit = rule.countPerWindow {
            // As the money total: no count is none used, unless KIFF couldn't read it.
            let read = counted[rule.action] ?? (unknown.contains(rule.action) ? nil : 0)
            card.calls = CardTotal(limit: limit, used: read, window: rule.window, remaining: read.map { max(0, limit - $0) })
        }
        return card
    }
}

/// The authority a taf holds. KIFF enforces it in production; the app shows it.
struct Card: Hashable, Codable {
    var rules: [CardRule]
    var issuedBy: String
    /// When the Card ends; nil when it has no end (KIFF gives no valid_until).
    var expires: Date?
    var revoked = false
}

enum TafState: String, Codable {
    case working, waiting, idle, paused, revoked
    /// Halted, on its own or with its account (kiff/tafs#236, item 13): nothing of it runs until resumed.
    case halted

    var label: String {
        switch self {
        case .working: return Words.Taf.State.working
        case .waiting: return Words.Taf.State.waiting
        case .idle: return Words.Taf.State.ready
        case .paused: return Words.Taf.State.paused
        case .revoked: return Words.Taf.State.stopped
        case .halted: return Words.Taf.State.halted
        }
    }
}

struct Taf: Identifiable, Hashable, Codable {
    var id = UUID()
    var name: String
    var job: String
    var tools: [String]
    var colorIndex: Int
    var card: Card
    var state: TafState = .idle
    var now: String = Words.Taf.State.ready
    /// Spent so far in the current window, per rule action.
    var used: [String: Money] = [:]
    /// Rule actions whose use KIFF could not read: shown as unknown, never as zero.
    /// Nil in sample mode.
    var usageUnknown: Set<String>?
    var counted: [String: Int] = [:]
    /// The KIFF Cards this taf holds, when signed in to KIFF.
    var kiffCardIDs: [String] = []
    /// Each of its KIFF Cards on its own, the live ones first (kiff/tafs#211); nil from an
    /// older tafs cloud, and in the sample.
    var kiffCards: [TafCard]?
    /// Its doors, as its avatar's rim shows them; nil when it has none, or before doors.
    var doors: [DoorLight]? = nil
    var avatarRim: AvatarRim? = nil
    /// Its health, as tafs cloud reads it (docs/reliability.md): nil when it wasn't read, and
    /// in the sample.
    var health: TafsCloud.Health? = nil
    /// What Home's row says in place of what it's doing, in tafs cloud's order: an otherwise
    /// idle taf that isn't healthy says its first reason (the list's `work.line`). A taf that's
    /// halted, needs its owner, is working, retrying, waiting or paused says that instead, so
    /// this is nil.
    var healthNow: String? = nil
    /// A taf with no schedule: tafs cloud's line for where its work comes from (`work.line`, "Works from its doors and its
    /// chat" for one with an open door), drawn on Home and on its Activity's runs; nil where tafs cloud sends none.
    var workLine: String? = nil
    /// Another agent whose setup stopped partway: a tap opens Coach's chat where it stopped,
    /// and its line says tafs cloud's words for it (docs/tafs.md).
    var finish: TafsCloud.HomeTaf.Finish? = nil
    /// A taf being set up (`setting_up`): listed among the tafs by its name, with no state, so
    /// never "Ready"; nothing to open but Coach's chat, for the person it was.
    var settingUp = false
    /// Discard, for the person whose setup it was, in tafs cloud's words; nil for anyone else.
    var discard: TafsCloud.Home.SettingUp.Discard? = nil
    /// tafs cloud's `work.attention`: `healthNow` says what went wrong, in place of "Working".
    var attention = false

    /// tafs cloud's rule (docs/api.md, a taf's `work`): while `work.attention` is true, the taf's status is `work.line` alone,
    /// with no state chip ("Ready", "Working") and no next run, so nothing says it's ready or running when it can't reach its
    /// app. Every surface reads it from here (the Tafs list, the Overview, the taf's page, the Watch), so none can differ.
    /// The line stands in only for "Ready" and "Working": a waiting, paused, halted or stopped taf keeps its own state and its
    /// own words ("Waiting on you", "Stopped"), as on the Mac and Android.
    var underAttention: Bool { attention && healthNow != nil && (state == .working || state == .idle) }
    /// The taf's status line: `work.line` under attention, else what it's doing now.
    var statusLine: String { underAttention ? healthNow ?? now : now }
    /// Whether its state chip is drawn: never under attention, which only a ready or working taf can be.
    var showsStateChip: Bool { !underAttention }
    /// Whether a next run is drawn for it: never under attention.
    var showsNextRun: Bool { !underAttention }
    /// A short word beside its name, as tafs cloud sends it: "Trial" for an open trial's
    /// entry (kiff/tafs#247); nil for a taf.
    var badge: String? = nil

    var initial: String { String(name.prefix(1)).uppercased() }

    /// The Cards its page draws: each KIFF Card, else its lines as one Card.
    var shownCards: [TafCard] {
        // In tafs cloud's order, never sorted again here: it puts in front the Card that has used
        // the most of its limit, live Cards before the others (docs/api.md). An unused Card no
        // longer goes before the one at work.
        if let kiffCards, !kiffCards.isEmpty { return kiffCards }
        return [TafCard.merged(id: "merged", title: name, rules: card.rules, expires: card.expires, active: !card.revoked,
                               used: used, unknown: usageUnknown ?? [], counted: counted)]
    }
}

/// One of a taf's doors, as its avatar's rim shows it: lit while open, amber while a
/// knock waits, grey while it rests for the day.
struct DoorLight: Hashable, Codable {
    var app: String
    var open: Bool
    var resting: Bool = false
    var knocks: Int = 0
    /// Replies held for the owner to send through this door, and the newest one's line as its notification said it
    /// (docs/doors.md): Needs you lists the taf in that line.
    var replies: Int = 0
    var replyLine: String? = nil
    /// That reply's run, and tafs cloud's words for setting it aside from Needs you ("Set aside"): it sends nothing and
    /// keeps the reply in the taf's doors. Nil when tafs cloud sends none.
    var replyRun: String? = nil
    var replySetAside: String? = nil

    init(app: String, open: Bool, resting: Bool = false, knocks: Int = 0, replies: Int = 0, replyLine: String? = nil,
         replyRun: String? = nil, replySetAside: String? = nil) {
        self.app = app; self.open = open; self.resting = resting; self.knocks = knocks
        self.replies = replies; self.replyLine = replyLine; self.replyRun = replyRun; self.replySetAside = replySetAside
    }

    enum CodingKeys: String, CodingKey {
        case app, open, resting, knocks, replies, replyLine = "reply_line", replyRun = "reply_run", replySetAside = "reply_set_aside"
    }
    /// What's missing reads as nothing to show, so a rim never stops the list loading.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        app = (try? c.decode(String.self, forKey: .app)) ?? ""
        open = (try? c.decode(Bool.self, forKey: .open)) ?? false
        resting = (try? c.decode(Bool.self, forKey: .resting)) ?? false
        knocks = (try? c.decode(Int.self, forKey: .knocks)) ?? 0
        replies = (try? c.decode(Int.self, forKey: .replies)) ?? 0
        replyLine = (try? c.decodeIfPresent(String.self, forKey: .replyLine)) ?? nil
        replyRun = Self.filled((try? c.decodeIfPresent(String.self, forKey: .replyRun)) ?? nil)
        replySetAside = Self.filled((try? c.decodeIfPresent(String.self, forKey: .replySetAside)) ?? nil)
    }

    /// A served line with something in it, else none.
    private static func filled(_ s: String?) -> String? {
        guard let s, !s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
        return s
    }
}

extension Taf {
    /// The newest reply held at its doors for the owner to send, its line (tafs cloud's): Needs you's row.
    var heldReplyLine: String? { (doors ?? []).last { $0.replies > 0 && $0.replyLine?.isEmpty == false }?.replyLine }
    /// Whether the taf waits in Needs you for its doors: a held reply does. A knock waits on nothing of the owner's, so it
    /// stays on the door's light and in its doors, never in Needs you (as tafs cloud's Needs you, the Mac and Android).
    var waitsInNeedsYou: Bool { heldReplyLine != nil }
    /// The newest held reply Needs you can set aside: its run and tafs cloud's words for the button, only with both served.
    var heldReplyAside: (run: String, words: String)? {
        for light in (doors ?? []).reversed() where light.replies > 0 {
            if let run = light.replyRun, let words = light.replySetAside { return (run, words) }
        }
        return nil
    }
}

/// An action a taf asked to take.
struct ProposedAction: Hashable, Codable {
    var action: String
    var summary: String         // "Refund order #1042"
    var amount: Money?
    var context: String = ""    // what the taf saw, in one line
}

/// An action outside the Card, waiting for the owner.
struct HeldCall: Identifiable, Hashable, Codable {
    var id = UUID()
    var tafID: UUID
    var proposed: ProposedAction
    var reason: String          // "Over $50 each"
    /// KIFF's reason on its own lines, when it wrote several (a per-send ask: what it sends, to whom, the subject, the
    /// message): drawn by the card alone. `reason` stays one line for the notification, the watch, the Record and every
    /// sentence it's put in. Nil for a one-line reason, or one saved before it.
    var reasonLines: String?
    var heldAt: Date
    var expiresAt: Date
    /// KIFF's id for this held call, when it came from KIFF.
    var kiffID: String?
    /// The proposal KIFF held, which its record files the call under.
    var proposalID: String?
    /// Whether approving it once can pass it (kiff/tafs#138, item 49): not when it's over a
    /// total the Card keeps across calls (a day's), which only a change to the Card can lift.
    var approvableOnce = true
    /// A sign-in fill in the owner's Chrome: allowing it takes a release this app can't make yet, so it offers
    /// no Approve once, Extra room or Allow, only Refuse. Optional, so a saved sample from before it still loads.
    var needsRelease: Bool?
    /// KIFF's accounting version for the hold, signed with the answer.
    var accountingVersion: Int?
    /// What a held money call moves, as KIFF read it (`moves`): drawn in KIFF's words in place of any amount worked out here.
    /// Optional, so a saved sample from before it still loads.
    var moves: HeldMoves?
    /// Other answers the Card allows besides approve and refuse ("return first").
    var nextSteps: [String] = []
    /// What the call is on, one line each, as KIFF keeps its arguments. Optional, so a
    /// saved sample from before it still loads.
    var details: [String]?
    /// Coach asks to install a version (kiff/tafs#206): approving it is installing it,
    /// switch and Card first, then this answer, in one Face ID. Nil for any other call.
    var install: VersionInstall?
    /// A held `version_install`, whatever its holder or arguments: never approved once or given extra room from its
    /// card, since that says "installed" for a version that isn't live. Only a version going live answers one (`install`,
    /// Coach's, read whole); any other is refused or installed from its taf's card. Optional, so a saved sample still loads.
    var heldInstall: Bool?
    /// The taf's own words, as KIFF keeps them with the hold (wave 1 item 4): what the call is
    /// on ("Order 1042") and the customer's reason. Plain lines, drawn under the taf's name and
    /// never in place of KIFF's amount, rule or action. Nil when the taf sent none.
    var tafAbout: String?
    var tafReason: String?
    /// The KIFF agent the call is held for, and each breach's outcome as KIFF names it: what
    /// "Allow this from now on" is decided from (docs/allow-from-now-on.md). Nil for a sample,
    /// or one saved before them.
    var agent: String?
    var breachOutcomes: [String]?
    /// KIFF's word that "Allow this from now on" is offered on this held call (`allowable`); nil when KIFF didn't say yes.
    var kiffAllowable: Bool?
    /// A step a taf wants to take in a paired Chrome (docs/chrome.md, "The approval card"): which site, what
    /// it does there in planque's words, and what the page showed. Nil for any other call.
    var browser: BrowserStep?
    /// A held purchase (Thune): the case and KIFF's words, drawn as sent. Nil for any other call.
    var purchase: Purchase?
    /// The purchase's case on its own, signed into every answer: set whenever the case reads, even when its words don't.
    var purchaseBinding: Purchase.Binding?
    /// A purchase whose words this app can't read: never approved here, and refused only when its case reads.
    var purchaseUnreadable: Bool?
    /// Something the owner must see before saying yes was sent but can't be read here (`CardException.partlyRead`): Refuse
    /// only, with `needs_you.held_unreadable`. Optional, so a saved sample from before it still loads.
    var partlyRead: Bool?
    /// A held mail send as it will leave (KIFF's `mail`, read from the call's own arguments): To, Cc, Bcc, From, Subject, the
    /// body and the files, drawn in place of the reason's lines. Nil for any other call, or one KIFF couldn't name whole:
    /// then the card draws the reason as before.
    var mail: HeldMail?
}

/// A held mail send, as KIFF names it from the call's own arguments (`mail` on a held call). Every field is drawn as sent:
/// the app works nothing out, and an address, subject or body never reads as checked beyond what KIFF says.
struct HeldMail: Hashable, Codable {
    struct Attachment: Hashable, Codable {
        /// The taf's own label for the file: drawn as the taf's, never as a checked file.
        let name: String
        /// The file the mail app actually attaches (`s3key`), as written.
        let file: String?
        let size: Int?
    }
    var to: [String] = []
    var cc: [String] = []
    var bcc: [String] = []
    var from: String?
    var subject: String?
    var body = ""
    /// `html` is shown as written, never rendered.
    var html = false
    var attachments: [Attachment] = []
    var reply = false
    var draft = false
    var signature = false
}

/// A held browser step, as the card draws it: each line made safe to draw, and never read for anything.
struct BrowserStep: Hashable, Codable {
    /// The registrable domain, drawn large ("shop.example").
    var site: String
    /// The exact origin, drawn small ("https://checkout.shop.example"); punycode as sent.
    var origin: String?
    /// The act in planque's words: the verb and the element's own label ("Click “Place order”").
    var actionWords: String
    /// The masked page's title and a short excerpt around the element.
    var pageTitle: String?
    var pageText: String?
    /// The basket's lines as read at that moment, when it's a checkout. Its total is KIFF's amount on the card.
    var basket: [String] = []
    /// The paired Chrome it would run in, by the name the owner gave it.
    var chromeName: String?
}

/// The taf and version a held version_install names, as Coach sent them: the taf's id in
/// tafs cloud, or its name.
struct VersionInstall: Hashable, Codable {
    var taf: String
    var n: Int
}

/// The owner's answer to a held call: approve it once, refuse it, refuse it with one of
/// the Card's next steps for the taf to follow ("Return first"), or give its Card the
/// extra room this call needs until that total resets (kiff/tafs#211, 6.13): KIFF's
/// change-card, the only answer that passes a call over a total kept across calls.
enum Answer: Hashable, Codable {
    case approveOnce
    case refuse
    case nextStep(String)
    case extraRoom
    /// Refused, with the person's own words for the taf ("make it shorter"): KIFF's reject with its signed `note`, no next
    /// step. The words only refuse: a changed send is a new hold and a new card.
    case change(String)

    /// The words signed and sent, stable across versions.
    var wireName: String {
        switch self {
        case .approveOnce: return "approve-once"
        case .refuse: return "reject"
        case .nextStep(let step): return "reject:\(step)"
        case .extraRoom: return "change-card"
        case .change: return "reject"
        }
    }
}

struct RecordEntry: Identifiable, Hashable, Codable {
    /// done and approved: the tool did it. notDone: allowed, but the tool refused it or it
    /// was never sent. sending: sent, the tool hasn't answered. unknown: whether the tool did
    /// it isn't known (kiff/tafs#115).
    enum Kind: String, Codable {
        case done, approved, refused, held, unknown, revoked, started, notDone = "not_done", sending
        /// Something done in tafs itself, not a call: a halt, a resume, a door's knock (kiff/tafs#236).
        case inTafs = "in_tafs"
    }

    var id = UUID()
    /// KIFF's id for the call (its operation): what a Chrome step's pictures are listed by.
    var proposalID: String? = nil
    var tafID: UUID
    var kind: Kind
    var title: String
    var detail: String
    var at: Date
    /// Present when the owner approved: the signature made on this iPhone.
    var signature: String?
    /// The owner approved it (a held call), whatever the tool then did.
    var ownerApproved: Bool?
    /// What the Record says of it (kiff/tafs#167): how much, what it acted on, a read, the
    /// owner's answer, and its receipt. What it acted on is KIFF's hash of it; its value is
    /// tafs' own (the run's call_ref, 30 days), shown only when it matches KIFF's hash.
    var amount: KIFFClient.ActivityCall.Amount?
    /// KIFF says the call moved money (its `payment`, or tafs cloud's `money_moved`). Only then does the receipt say
    /// "moved" and the Record count it under Money moved; an amount alone (an invoice written, a transfer requested)
    /// moved nothing.
    var moneyMoved: Bool? = nil
    var readOnly: Bool?
    var entityID: String?
    /// The tool as KIFF names it ("list_inboxes_k3f9"): which connection it went through.
    var action: String? = nil
    var onHash: String?
    var onArg: String?
    var onValue: String?
    var answer: KIFFClient.ActivityCall.Answer?
    var receipt: KIFFClient.ActivityCall.Receipt?
    /// A purchase's line: the case KIFF's signed purchase receipt is read by (docs/purchases.md). Nil for any other call.
    var purchaseCase: String?
    var why: [String]?
    /// When the call was made (KIFF's first decision), and why it wasn't sent, in KIFF's words.
    var madeAt: Date?
    var reason: String?
    /// KIFF allowed the call and the vendor refused it, and it still counts against the
    /// Card's totals (kiff/tafs#211, 6.13).
    var refusedByTool: Bool?
    /// Who refused it at the tool: the vendor as connected, when known.
    var refusedBy: String?
    /// Its title is this phone's own line for the owner's answer ("Refused by you · 08:56 ·
    /// …"), so the chat shows it as it is. KIFF's lines, titled by the action, leave it unset.
    var byYou: Bool? = nil
    /// "Report this payment": its receipt's id and when the payment was made, only where tafs cloud offers it (a payment this
    /// reader may report); and when it was reported, which takes the button away.
    var reportTraceID: String? = nil
    var reportMadeAt: Date? = nil
    var reportedAt: Date? = nil
}

struct AvatarRim: Codable, Hashable { let visible: Bool; let tint: String; let length: Double }

extension HeldCall {
    /// KIFF's next steps on the card: never for a purchase, which is approved or refused only, nor for a call read only in part.
    var offersNextSteps: Bool { purchase == nil && purchaseUnreadable != true && partlyRead != true }
    /// Change, which refuses a held mail send with the person's words for the taf: not for a call read only in part, which is
    /// refused only.
    var offersChange: Bool { mail != nil && kiffID != nil && partlyRead != true }
    /// Refuse: on every held call, a call read only in part too, except a purchase whose case can't be signed as sent.
    var offersRefuse: Bool { (purchase == nil && purchaseUnreadable != true) || purchaseBinding != nil }
}
