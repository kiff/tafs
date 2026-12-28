import SwiftUI

/// The plan cards, a minimal single list: KIFF's offering as one column of full-width cards, the
/// same on a phone, an iPad and a Mac, scrolled with the page. Each card: the plan's name and who it's for, the App Store's
/// price and KIFF's period line, one filled button (the same on every card, so none looks disabled), and
/// what it adds to the plan before it. The subscription terms and KIFF's renewal line are once, under the cards. No bar, no
/// badge, no price per credits: every figure is KIFF's or the App Store's.
struct PlanCards: View {
    @EnvironmentObject private var model: AppModel
    @ObservedObject var purchases: Purchases
    let offering: Offering
    /// Once the App Store took a plan, whether or not KIFF has added it yet: the confirmation (`AppModel.purchaseConfirm`)
    /// says which.
    let bought: () -> Void

    var body: some View {
        let plans = offering.plans
        VStack(alignment: .leading, spacing: 16) {
            ForEach(Array(plans.enumerated()), id: \.element.id) { i, plan in
                card(plan, before: i > 0 ? plans[i - 1] : nil)
            }
            // The subscription paragraph, once under the cards (App Review 3.1.2): each plan sold here, its period and
            // price, that it renews until cancelled, then how to cancel. Each card keeps its price and period by its button.
            if let terms = SoloView.terms(plans.filter { offering.draw($0) == .choose }.compactMap { plan in priced(plan).map { (plan: plan.name, product: $0) } }) {
                Text(terms).scaledFont(13).foregroundColor(Theme.dim).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("plans.terms")
            }
            if let line = offering.words.renews {
                Text(verbatim: line).scaledFont(13).foregroundColor(Theme.dim).fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    /// The App Store's product for a plan, once it has priced it with a period, KIFF's or the App Store's: a price is
    /// drawn only with its period (App Review 3.1.2), so without one the plan is as unpriced, on its card and in the terms.
    private func priced(_ plan: Offering.Item) -> StoreProduct? {
        Self.priced(plan, in: offering, products: purchases.products)
    }

    static func priced(_ plan: Offering.Item, in offering: Offering, products: [String: StoreProduct]) -> StoreProduct? {
        plan.product.flatMap { products[$0] }.flatMap { offering.words.perMonth != nil || $0.subscription?.period != nil ? $0 : nil }
    }

    /// What's in a card's button's place, as vectors/plan-cards.json names it, never empty: Choose; Current plan; KIFF's
    /// billed-elsewhere line where another store bills the plan and KIFF sent it; the App Store hasn't priced it (with a
    /// period) for this account; or, for any other card `Offering.draw` draws none for, not available here.
    enum Slot: String {
        case choose, current, scheduled
        case billedElsewhere = "billed_elsewhere", notPriced = "not_priced", notAvailable = "not_available"
    }

    static func slot(_ plan: Offering.Item, in offering: Offering, priced: StoreProduct?) -> Slot {
        switch offering.draw(plan) {
        case .current: return .current
        // KIFF's mark with its line, where a tap wouldn't buy (Android's `cardSlot`); a mark with no line is any card.
        case .none where plan.scheduled && plan.scheduledLine != nil: return .scheduled
        case .none: return offering.billedByAnother && offering.billedElsewhere != nil ? .billedElsewhere : .notAvailable
        case .choose: return priced == nil ? .notPriced : .choose
        }
    }

    /// One plan, full width: its name and who it's for; the App Store's price on one line and KIFF's period line; its button
    /// (Choose where KIFF says it can be bought here, Current plan on the account's, KIFF's billed-elsewhere line when
    /// another store bills it); then what it adds to `before`, the plan above it ("Everything in Solo,
    /// plus:"), or all it includes for the first.
    @ViewBuilder private func card(_ plan: Offering.Item, before: Offering.Item?) -> some View {
        let product = priced(plan)
        VStack(alignment: .leading, spacing: 10) {
            Text(verbatim: plan.name).scaledFont(20, weight: .bold, design: .rounded, relativeTo: .title3).foregroundColor(Theme.ink)
            if let who = plan.who {
                Text(verbatim: who).scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
            }
            if let product {
                // The price on one line, never broken: scaled down to fit instead.
                Text(verbatim: product.displayPrice).scaledFont(26, weight: .bold, design: .rounded, relativeTo: .title).foregroundColor(Theme.ink)
                    .lineLimit(1).minimumScaleFactor(0.5)
                    .accessibilityIdentifier("plans.price.\(plan.id)")
                // KIFF's period line; without one, the App Store's own period, so a price is never drawn without its length.
                Group {
                    if let perMonth = offering.words.perMonth {
                        Text(verbatim: perMonth)
                    } else if let period = product.subscription?.period {
                        Text(Words.Billing.pricePer(price: product.displayPrice, period: period))
                    }
                }
                .scaledFont(13).foregroundColor(Theme.dim).fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("plans.period.\(plan.id)")
            }
            button(plan, product: product)
            let builds = before.map { Self.builds(plan, on: $0) } ?? false
            let lines = builds ? Self.adds(plan, to: before) : plan.included
            if !lines.isEmpty {
                if builds, let before { Eyebrow(text: Words.Plans.everythingIn(plan: before.name)) }
                ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                    Label { Text(verbatim: line).scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true) }
                        icon: { Image(systemName: "checkmark").foregroundColor(Theme.ok) }
                }
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.panel)
        .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(Theme.line, lineWidth: 1))
        .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("plans.card.\(plan.id)")
    }

    /// Whether a plan builds on the one before it, so its card can say "Everything in {before}, plus:": every line KIFF
    /// gives the plan before is this plan's too, but its credits line (the included line that starts with KIFF's own
    /// `line` for it, "500 credits a month…"), which a larger plan replaces. Otherwise the card lists all this plan
    /// includes, with no heading.
    static func builds(_ plan: Offering.Item, on before: Offering.Item) -> Bool {
        let has = Set(plan.included)
        let missing = before.included.filter { !has.contains($0) }
        return !before.included.isEmpty && !before.line.isEmpty && missing.allSatisfy { $0.hasPrefix(before.line) } && missing.count <= 1
    }

    /// What a card lists after "Everything in …, plus:": all it includes for the first plan; after it, only the lines KIFF
    /// gives this plan that the plan before doesn't have, in KIFF's order. KIFF's own lines, never the app's.
    static func adds(_ plan: Offering.Item, to before: Offering.Item?) -> [String] {
        guard let before else { return plan.included }
        let had = Set(before.included)
        return plan.included.filter { !had.contains($0) }
    }

    @ViewBuilder private func button(_ plan: Offering.Item, product: StoreProduct?) -> some View {
        // What's drawn is `Slot`, from `Offering.draw` (the rule vectors/offering-buy.json pins) and the App Store's price,
        // as vectors/plan-cards.json pins it.
        let slot = Self.slot(plan, in: offering, priced: product)
        if slot == .current {
            Text(Words.Plans.current).scaledFont(15, weight: .semibold).foregroundColor(Theme.ok)
                .accessibilityIdentifier("plans.current.\(plan.id)")
        } else if slot == .scheduled {
            // KIFF's line where the store already holds the move: no Choose, which would ask for the same change again.
            Text(verbatim: plan.scheduledLine ?? "").scaledFont(13).foregroundColor(Theme.soft)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("plans.scheduled.\(plan.id)")
        } else if slot == .billedElsewhere || slot == .notAvailable {
            // KIFF's own line in the button's place where it sent one (another store bills the plan); else the app's own,
            // so a card is never blank.
            Group {
                if slot == .billedElsewhere, let elsewhere = offering.billedElsewhere {
                    Text(verbatim: elsewhere)
                } else {
                    Text(Words.Plans.notAvailable)
                }
            }
            .scaledFont(13).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
            .accessibilityIdentifier("plans.none.\(plan.id)")
        } else if slot == .notPriced {
            // KIFF sells it here, but the App Store hasn't priced it for this account: said in the button's place, never a
            // blank card or a price from anywhere else.
            Text(Words.Plans.notAvailableAppStore(plan: plan.name)).scaledFont(13).foregroundColor(Theme.soft)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("plans.unavailable.\(plan.id)")
        } else {
            // The free trial above Choose, where the App Store gives this person one.
            if let product, let trial = Self.trialLine(product) {
                Text(trial).scaledFont(15).foregroundColor(Theme.ok).fixedSize(horizontal: false, vertical: true)
            }
            // One full-width filled button on every card, its whole title wrapped rather than cut.
            Button { choose(plan) } label: {
                Text(Words.Plans.choose(plan: plan.name)).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(PrimaryButtonStyle())
            .confirming()
            // While the last read of KIFF's offering failed, the plans shown may be out of date: Read again first.
            .disabled(purchases.busy || model.offeringError != nil)
            .accessibilityIdentifier("plans.buy.\(plan.id)")
        }
    }

    /// "Starts with a 1-week free trial" where the App Store gives this person an intro trial on the product; nil
    /// otherwise, and nothing is drawn.
    static func trialLine(_ product: StoreProduct) -> String? {
        product.subscription?.freeTrial.map { Words.Billing.startsFree(trial: "\($0)") }
    }

    private func choose(_ plan: Offering.Item) {
        Task { if await model.subscribe(plan) { bought() } }
    }
}
