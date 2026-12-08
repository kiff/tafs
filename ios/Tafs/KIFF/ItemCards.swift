import Foundation

/// tafs cloud's two item Cards (runtime/src/cloud/items-mcp.ts, `ITEM_CARDS`): what a taf with no app may carry and
/// nothing else, so it can keep its own items. The phone judges them on its own read of KIFF's draft, never on tafs
/// cloud's word alone: a no-app approval is signed only when every Card is exactly one of these, for the draft's own
/// agent (`onlyItemCards`). The rule is tafs cloud's `onlyItemCards` and `itemCardsRefusal`, key for key.
enum ItemCards {
    struct Card: Equatable {
        let id: String
        let actions: [String]
        let limit: Double
    }

    static let cards: [Card] = [
        Card(id: "items-write", actions: ["tafs_create_item", "tafs_update_item"], limit: 500),
        Card(id: "items-read", actions: ["tafs_list_items", "tafs_read_item"], limit: 2000),
    ]

    /// Every item action, as tafs cloud names them.
    static var actions: [String] { cards.flatMap(\.actions) }

    /// A Card's keys KIFF may show beside the ones tafs cloud drafts: the draft's agent and domain, its lines, and a
    /// revision's own words about the Card in force. None of them grants anything.
    private static let cardKeys: Set<String> = ["id", "on_exceed", "grants", "aggregates", "subject", "domain", "lines", "revises", "current", "unchanged"]
    /// A count's keys: its quantity, limit and window, and KIFF's words for it.
    private static let countKeys: Set<String> = ["quantity", "limit", "window", "quantity_of", "unit", "scale", "pending_text"]

    /// Whether a draft's Cards, as KIFF's draft view sent them, are tafs cloud's item Cards and nothing else, each once,
    /// for `agent` (the draft's own): the only Cards a taf with no app may be approved with. No Card at all is not this.
    static func only(_ cards: [JSONValue], agent: String) -> Bool { refusal(cards, agent: agent) == nil }

    /// Which check refuses these Cards as a no-app taf's item Cards, by name, never a word of the Cards; nil when they
    /// pass. The terms are the app's own (`cards`), never read from tafs cloud's answer or from KIFF's words (`lines`,
    /// `current`), which change nothing here.
    static func refusal(_ cards: [JSONValue], agent: String) -> String? {
        guard !cards.isEmpty else { return "no_cards" }
        // The Cards are judged for the draft's own agent: a draft that names none is never approvable with them.
        guard !agent.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return "no_agent" }
        var seen = Set<String>()
        for raw in cards {
            guard case .object(let c) = raw else { return "card_not_object" }
            guard let want = itemCard(c, agent: agent) else { return "not_an_item_card" }
            guard !seen.contains(want.id) else { return "item_card_twice" }
            seen.insert(want.id)
            if let why = terms(c, want, agent: agent) { return why }
        }
        return nil
    }

    /// The item Card this one is, by its id or that id under the draft's own agent (`<agent>-items-write`); never another
    /// agent's.
    private static func itemCard(_ c: [String: JSONValue], agent: String) -> Card? {
        guard case .string(let id)? = c["id"] else { return nil }
        return cards.first { $0.id == id || (!agent.isEmpty && id == "\(agent)-\($0.id)") }
    }

    /// Which of a Card's terms isn't exactly tafs cloud's, or nil.
    private static func terms(_ c: [String: JSONValue], _ want: Card, agent: String) -> String? {
        guard Set(c.keys).isSubset(of: cardKeys) else { return "card_key" }
        // A revision names only its own Card, and says whether it's unchanged in words alone.
        if let revises = c["revises"], revises != c["id"] { return "revises_other" }
        if let unchanged = c["unchanged"] { guard case .bool = unchanged else { return "unchanged_not_bool" } }
        if let subject = c["subject"], subject != .string(agent) { return "subject" }
        if let domain = c["domain"], domain != .string("gateway") { return "domain" }
        guard c["on_exceed"] == .string("refuse") else { return "on_exceed" }
        guard c["hold_expiry"] == nil else { return "hold_expiry" }
        // Exactly that Card's actions, each grant an action and, at most, its tool's title.
        guard case .array(let grants)? = c["grants"] else { return "grants" }
        var actions: [String] = []
        for g in grants {
            guard case .object(let grant) = g, Set(grant.keys).isSubset(of: ["action", "title"]),
                  case .string(let action)? = grant["action"] else { return "grant_key" }
            actions.append(action)
        }
        guard actions.count == want.actions.count, Set(actions) == Set(want.actions) else { return "actions" }
        // One daily count, at tafs cloud's limit.
        guard case .array(let counts)? = c["aggregates"], counts.count == 1, case .object(let count) = counts[0] else { return "aggregates" }
        guard Set(count.keys).isSubset(of: countKeys) else { return "count_key" }
        guard count["quantity"] == .string("count"), count["limit"] == .number(want.limit), count["window"] == .string("calendar_day") else {
            return "count"
        }
        return nil
    }
}
