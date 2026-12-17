import Foundation

/// What's on sale in one channel for this account, in the reader's language (`GET /v1/offering?channel=apple`,
/// contracts/kiff-offering-*.json): the plan screens of app 1.2 draw it as given. KIFF decides every line, the bar's
/// share, which plan a screen opens on and what can be bought; the App Store's own price string is the only price the
/// app shows (a store channel carries none). Read leniently: an item that doesn't read is left out, never the list, and
/// a field that doesn't read is as if absent.
struct Offering: Decodable, Equatable {
    /// One plan or pack, in KIFF's display order.
    struct Item: Decodable, Equatable, Identifiable {
        enum Kind: String { case plan, pack }

        let id: String
        let kind: Kind
        /// "Solo Plus", as KIFF names it.
        let name: String
        /// KIFF's line for it ("3,000 credits a month").
        let line: String
        /// Its monthly credits (a plan) or its credits (a pack).
        let credits: Int
        /// Who it's for, in KIFF's words; a plan only.
        var who: String? = nil
        /// Its badge ("New", "Best value"), when it has one.
        var badge: String? = nil
        /// Its credits as a share of the largest plan listed, 0 to 100, as KIFF works it out; a plan only.
        var barPercent: Int? = nil
        /// What's included, a line each, in KIFF's words.
        var included: [String] = []
        /// The product it's sold as in this channel (the App Store's product id on `apple`).
        var product: String? = nil
        /// The plan the account is on, as KIFF marks it.
        var current = false
        /// The one plan a plan screen opens on and outlines.
        var featured = false
        /// It can be bought in this channel now; without it, no Buy is drawn for it.
        var buy = false
        /// What choosing it does from the plan the account is on ("upgrade", "downgrade"), with KIFF's line for it.
        var change: String? = nil
        var changeNote: String? = nil
        /// KIFF's mark: the store has scheduled the account's move to this plan at its renewal (a downgrade chosen in the
        /// period), so there's nothing to choose, which would ask the App Store for the same change again.
        var scheduled = false
        /// KIFF's line for a `scheduled` plan, drawn in the button's place as sent ("You'll move to … on …").
        var scheduledLine: String? = nil
        /// A pack bought once (the First month pack).
        var once = false

        enum CodingKeys: String, CodingKey {
            case id, kind, name, line, credits, who, badge, included, product, current, featured, buy, change, once, scheduled
            case barPercent = "bar_pct", changeNote = "change_note", scheduledLine = "scheduled_line"
        }

        init(id: String, kind: Kind, name: String, line: String, credits: Int) {
            self.id = id; self.kind = kind; self.name = name; self.line = line; self.credits = credits
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            // An item with no id, a kind this app doesn't know, nothing visible to name it, or no credits, is no card: left
            // out. A plan KIFF sends with an empty `line` is still listed, with "" (vectors/plan-cards.json): it just can't be
            // built on. A pack's line is its only name in Add credits, so a pack without one is still left out.
            guard let id = Offering.text(c, .id), id.range(of: #"\A[a-z0-9][a-z0-9_-]{0,63}\z"#, options: .regularExpression) != nil,
                  let kind = Offering.text(c, .kind).flatMap(Kind.init(rawValue:)),
                  let name = Offering.text(c, .name),
                  let line = Offering.text(c, .line) ?? (kind == .plan ? ((try? c.decodeIfPresent(String.self, forKey: .line)) ?? nil).map({ _ in "" }) : nil),
                  let credits = (try? c.decodeIfPresent(Int.self, forKey: .credits)) ?? nil, credits > 0 else {
                throw DecodingError.dataCorrupted(.init(codingPath: c.codingPath, debugDescription: "an offering item that doesn't read"))
            }
            self.init(id: id, kind: kind, name: name, line: line, credits: credits)
            who = Offering.text(c, .who)
            badge = Offering.text(c, .badge)
            barPercent = ((try? c.decodeIfPresent(Int.self, forKey: .barPercent)) ?? nil).map { min(max($0, 0), 100) }
            included = ((try? c.decodeIfPresent([String?].self, forKey: .included)) ?? nil)?
                .compactMap { $0.flatMap(Offering.visible) } ?? []
            product = Offering.text(c, .product)
            current = Offering.flag(c, .current)
            featured = Offering.flag(c, .featured)
            buy = Offering.flag(c, .buy)
            change = Offering.text(c, .change)
            changeNote = Offering.text(c, .changeNote)
            once = Offering.flag(c, .once)
            scheduled = Offering.flag(c, .scheduled)
            scheduledLine = Offering.text(c, .scheduledLine)
        }
    }

    /// KIFF's lines that depend on the account, the channel or the country. The view's fixed labels are the app's own.
    struct Words: Decodable, Equatable {
        /// This channel's renewal line, under the plans.
        var renews: String? = nil
        /// Drawn instead of any Buy when nothing is on sale here.
        var none: String? = nil
        /// Drawn in the plans' buttons' place when another channel bills the plan ("Your plan is billed by Google Play…").
        var billedElsewhere: String? = nil
        /// After each plan's price: "a month, VAT included" or "a month", as KIFF decides for the country.
        var perMonth: String? = nil
        var packsTitle: String? = nil
        var packsSub: String? = nil
        /// Where a plan must be cancelled before another is chosen (kiff.dev's billing portal).
        var cancelFirst: String? = nil

        enum CodingKeys: String, CodingKey {
            case renews, none
            case billedElsewhere = "billed_elsewhere", perMonth = "per_month", packsTitle = "packs_title"
            case packsSub = "packs_sub", cancelFirst = "cancel_first"
        }

        init() {}

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            renews = Offering.text(c, .renews)
            none = Offering.text(c, .none)
            billedElsewhere = Offering.text(c, .billedElsewhere)
            perMonth = Offering.text(c, .perMonth)
            packsTitle = Offering.text(c, .packsTitle)
            packsSub = Offering.text(c, .packsSub)
            cancelFirst = Offering.text(c, .cancelFirst)
        }
    }

    /// The channel this was read for (`apple`).
    let channel: String
    /// The store that bills purchases in this channel (`apple` on the App Store's channel); the channel's own name when
    /// KIFF doesn't say.
    var store: String? = nil
    /// Who bills the account's plan (`stripe`, `apple`, `google`, `contract`); nil with no plan.
    var billedBy: String? = nil
    /// The store's subscriptions page, when this channel's store bills the plan: only an https page.
    var manageURL: URL? = nil
    /// Every item that reads, in KIFF's order, each id once.
    var items: [Item] = []
    var words = Words()

    enum CodingKeys: String, CodingKey { case channel, store, items, words; case billedBy = "billed_by", manageURL = "manage_url" }

    init(channel: String, items: [Item] = [], words: Words = Words()) {
        self.channel = channel; self.items = items; self.words = words
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let channel = Offering.text(c, .channel) else {
            throw DecodingError.dataCorrupted(.init(codingPath: c.codingPath, debugDescription: "an offering with no channel"))
        }
        self.init(channel: channel)
        store = Offering.text(c, .store)
        billedBy = Offering.text(c, .billedBy)
        manageURL = Offering.text(c, .manageURL).flatMap(URL.init(string:)).flatMap { $0.scheme == "https" && $0.host != nil ? $0 : nil }
        var seen = Set<String>()
        items = (((try? c.decodeIfPresent([LenientItem<Item>].self, forKey: .items)) ?? nil) ?? [])
            .compactMap(\.value).filter { seen.insert($0.id).inserted }
        words = ((try? c.decodeIfPresent(Words.self, forKey: .words)) ?? nil) ?? Words()
    }

    /// The plans, in KIFF's order.
    var plans: [Item] { items.filter { $0.kind == .plan } }
    /// The packs, in KIFF's order.
    var packs: [Item] { items.filter { $0.kind == .pack } }
    /// The plan a plan screen opens on: KIFF's featured one, else the first listed; nil with no plan.
    var opening: Item? { plans.first(where: \.featured) ?? plans.first }
    /// Another store bills the account's plan, decided from `billed_by` against this channel's own store alone (never from
    /// whether KIFF sent a line for it): then no plan is bought or changed here, whatever `buy` or `change` say.
    var billedByAnother: Bool {
        guard let billedBy else { return false }
        return billedBy != Self.biller(of: store ?? channel)
    }

    /// Who bills purchases made in a channel, as `billed_by` names it: the App Store on `apple`, Google Play on `google`,
    /// Stripe on kiff.dev (`web`). A channel this app doesn't know bills nothing, so a plan billed anywhere is elsewhere.
    static func biller(of channel: String) -> String? {
        ["apple": "apple", "google": "google", "web": "stripe"][channel]
    }
    /// KIFF's line for that, drawn in the plans' buttons' place: display only, never what decides it.
    var billedElsewhere: String? { words.billedElsewhere }
    /// Every App Store product this channel names, once each, in KIFF's order: what StoreKit is asked for.
    var products: [String] {
        var all: [String] = []
        for product in items.compactMap(\.product) where !all.contains(product) { all.append(product) }
        return all
    }

    /// A line as drawn: no direction character, and none at all when nothing visible is left.
    static func visible(_ value: String) -> String? {
        let clean = KIFFMapping.visible(value)
        return clean.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : clean
    }

    fileprivate static func text<K: CodingKey>(_ c: KeyedDecodingContainer<K>, _ key: K) -> String? {
        ((try? c.decodeIfPresent(String.self, forKey: key)) ?? nil).flatMap(visible)
    }

    /// A flag is true only on KIFF's own `true`: absent, null or anything else is false.
    fileprivate static func flag<K: CodingKey>(_ c: KeyedDecodingContainer<K>, _ key: K) -> Bool {
        ((try? c.decodeIfPresent(Bool.self, forKey: key)) ?? nil) == true
    }
}

/// What a plan screen draws for an item and what tapping it buys (vectors/offering-buy.json, the App Store's cases): an item
/// draws Choose only with KIFF's `buy`, a product, and not current; a plan also not while another store bills the account's
/// plan. A plan that replaces one (a `change`, a plan billed at all, or a current plan) draws Choose only on a store that
/// replaces plans, with the current plan listed with its product, and its tap replaces only when this store account holds
/// that plan's subscription; otherwise nothing is bought. A trial changes neither.
extension Offering {
    enum Draw: String { case choose, current, none }

    enum Tap: Equatable {
        case purchase(String)
        case replace(from: String, to: String)
        /// `not_drawn` (no button was drawn) or `store_account` (this store account doesn't hold the current plan).
        case nothing(String)
    }

    /// Some plan draws Choose: what makes the page "Choose a plan". KIFF always lists the current plan, so a list holding
    /// only that one offers nothing to choose.
    var offersAPlan: Bool { plans.contains { draw($0) == .choose } }

    /// Whether choosing this plan replaces the account's plan rather than starting a first one.
    func replaces(_ item: Item) -> Bool {
        item.kind == .plan && (item.change != nil || billedBy != nil || plans.contains(where: \.current))
    }

    func draw(_ item: Item) -> Draw {
        if item.current { return .current }
        guard item.buy, item.product != nil else { return .none }
        if item.kind == .plan {
            if billedByAnother { return .none }
            if replaces(item) {
                // kiff.dev's checkout doesn't change plans; a store does, from the current plan's own product.
                guard Self.biller(of: store ?? channel) != "stripe",
                      plans.first(where: \.current)?.product != nil else { return .none }
            }
        }
        return .choose
    }

    /// What tapping the item does, given the subscription product this store account holds for the signed-in account
    /// (`owns`; nil for none, one held for another account, or unread).
    func tap(_ item: Item, owns: String?) -> Tap {
        guard draw(item) == .choose, let product = item.product else { return .nothing("not_drawn") }
        guard replaces(item) else { return .purchase(product) }
        guard let from = plans.first(where: \.current)?.product, owns == from else { return .nothing("store_account") }
        return .replace(from: from, to: product)
    }
}
