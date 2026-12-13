import Foundation

/// What the car may show and say (docs/ios-app.md › CarPlay): a taf's name, its state, and the short kind of what a held call
/// or question asks ("a refund", "a payment"), never the taf's own words, an amount, a reason, a customer's name or a code.
/// Passengers see the screen and hear the voice, so the full text stays on the phone.
enum CarLines {
    /// The kind of thing a held call asks, from its action's name alone (`ProposedAction.action`, e.g. "refund",
    /// "pay_invoice", "grant_access"). Anything this list doesn't know is just "a request".
    enum Kind: String, CaseIterable, Equatable {
        case refund, payment, reply, shipment, access, cancellation, deletion, change, request
    }

    static func kind(of action: String) -> Kind {
        let words = Set(action.lowercased().split { !$0.isLetter }.map(String.init))
        for (kind, marks) in marks where !words.isDisjoint(with: marks) { return kind }
        return .request
    }

    /// The order the kinds are tried in, so "refund_payment" reads as a refund, "cancel_subscription" as a cancellation,
    /// never a payment, and "delete_customer" as a deletion, never a change.
    private static let marks: [(Kind, Set<String>)] = [
        (.refund, ["refund", "refunds", "chargeback", "credit"]),
        (.cancellation, ["cancel", "cancellation", "unsubscribe", "terminate"]),
        // Before a change: a deletion never sounds like an edit where the person only hears what waits.
        (.deletion, ["delete", "deletion", "remove", "removal", "purge", "erase", "destroy", "wipe", "trash"]),
        (.access, ["access", "grant", "revoke", "permission", "invite", "offboard", "onboard", "seat"]),
        (.shipment, ["ship", "reship", "shipment", "shipping", "label", "return", "parcel", "fulfil", "fulfill"]),
        (.payment, ["pay", "payment", "invoice", "charge", "transfer", "payout", "purchase", "buy", "order"]),
        (.reply, ["reply", "send", "email", "mail", "message", "post", "respond", "sms"]),
        (.change, ["update", "edit", "change", "set", "create", "add"]),
    ]

    /// The car's first screen: the tafs talked to lately, in that order, then the others as Your tafs lists them. A halted
    /// or stopped taf takes no call, so it's left out.
    static func rows(tafs: [Taf], cloudID: (UUID) -> String?, lately: [String]) -> (lately: [Taf], others: [Taf]) {
        let callable = tafs.filter { $0.state != .halted && $0.state != .revoked }
        let first = lately.compactMap { id in callable.first { cloudID($0.id) == id } }
        let others = callable.filter { taf in !first.contains { $0.id == taf.id } }
        return (first, others)
    }
}

extension CarLines.Kind {
    /// The kind in the app's words, as the car shows it ("a refund").
    var words: String {
        switch self {
        case .refund: return Words.Car.kindRefund
        case .payment: return Words.Car.kindPayment
        case .reply: return Words.Car.kindReply
        case .shipment: return Words.Car.kindShipment
        case .access: return Words.Car.kindAccess
        case .cancellation: return Words.Car.kindCancellation
        case .deletion: return Words.Car.kindDelete
        case .change: return Words.Car.kindChange
        case .request: return Words.Car.kindRequest
        }
    }
}

/// The tafs this phone talked to lately, most recent first, kept on the phone only (the car's first screen). Pins stay on
/// the watch (the owner's choice, 13 Dec), so the car orders by the last calls instead. Ids only, never what was said.
enum CarLately {
    static let key = "car.lately"
    static let most = 4

    static func noted(_ cloudID: String, in list: [String]) -> [String] {
        guard !cloudID.isEmpty else { return list }
        return Array(([cloudID] + list.filter { $0 != cloudID }).prefix(most))
    }

    static func note(_ cloudID: String, defaults: UserDefaults = .standard) {
        defaults.set(noted(cloudID, in: list(defaults)), forKey: key)
    }

    static func list(_ defaults: UserDefaults = .standard) -> [String] { defaults.stringArray(forKey: key) ?? [] }
}
