import Foundation

/// What the car may show and say (docs/ios-app.md › CarPlay): a taf's name, its state, and the short kind of what a held call
/// or question asks ("a refund", "a payment"), never the taf's own words, an amount, a reason, a customer's name or a code.
/// Passengers see the screen and hear the voice, so the full text stays on the phone.
enum CarLines {
    /// The kind of thing a held call asks, from its action's name alone (`ProposedAction.action`, e.g. "refund",
    /// "pay_invoice", "grant_access"). Anything this list doesn't know is just "a request".
    enum Kind: String, CaseIterable, Equatable {
        case refund, payment, reply, shipment, access, cancellation, change, request
    }

    static func kind(of action: String) -> Kind {
        let words = Set(action.lowercased().split { !$0.isLetter }.map(String.init))
        for (kind, marks) in marks where !words.isDisjoint(with: marks) { return kind }
        return .request
    }

    /// The order the kinds are tried in, so "refund_payment" reads as a refund and "cancel_subscription" as a
    /// cancellation, never a payment.
    private static let marks: [(Kind, Set<String>)] = [
        (.refund, ["refund", "refunds", "chargeback", "credit"]),
        (.cancellation, ["cancel", "cancellation", "unsubscribe", "terminate"]),
        (.access, ["access", "grant", "revoke", "permission", "invite", "offboard", "onboard", "seat"]),
        (.shipment, ["ship", "reship", "shipment", "shipping", "label", "return", "parcel", "fulfil", "fulfill"]),
        (.payment, ["pay", "payment", "invoice", "charge", "transfer", "payout", "purchase", "buy", "order"]),
        (.reply, ["reply", "send", "email", "mail", "message", "post", "respond", "sms"]),
        (.change, ["update", "edit", "change", "set", "delete", "remove", "create", "add"]),
    ]
}
