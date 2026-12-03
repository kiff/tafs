import SwiftUI

/// The plan cards, a minimal single list: KIFF's offering as one column of full-width cards, the
/// same on a phone, an iPad and a Mac, scrolled with the page. Each card: the plan's name and who it's for, the App Store's
/// price and KIFF's period line, one filled button (the same on every card, so none looks disabled), "Cancel anytime", and
/// what it adds to the plan before it. The subscription terms and KIFF's renewal line are once, under the cards. No bar, no
/// badge, no price per credits: every figure is KIFF's or the App Store's.
struct PlanCards: View {
    @EnvironmentObject private var model: AppModel
    @ObservedObject var purchases: Purchases
    let offering: Offering
    /// After a plan is bought and KIFF reads it.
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

    /// The App Store's product for a plan, once it has priced it.
    private func priced(_ plan: Offering.Item) -> StoreProduct? { plan.product.flatMap { purchases.products[$0] } }

    /// One plan, full width: its name and who it's for; the App Store's price on one line and KIFF's period line; its button
    /// (Choose where KIFF says it can be bought here, Current plan on the account's, KIFF's billed-elsewhere line when
    /// another store bills it); "Cancel anytime"; then what it adds to `before`, the plan above it ("Everything in Solo,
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
                    } else {
                        Text(Words.Billing.pricePer(price: product.displayPrice, period: product.subscription?.period ?? Words.Usage.month))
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
    /// gives the plan before is this plan's too, but at most one, the one a larger plan replaces (its credits a month).
    /// Otherwise the card lists all this plan includes, with no heading.
    static func builds(_ plan: Offering.Item, on before: Offering.Item) -> Bool {
        let has = Set(plan.included)
        return !before.included.isEmpty && before.included.filter { !has.contains($0) }.count <= 1
    }

    /// What a card lists after "Everything in …, plus:": all it includes for the first plan; after it, only the lines KIFF
    /// gives this plan that the plan before doesn't have, in KIFF's order. KIFF's own lines, never the app's.
    static func adds(_ plan: Offering.Item, to before: Offering.Item?) -> [String] {
        guard let before else { return plan.included }
        let had = Set(before.included)
        return plan.included.filter { !had.contains($0) }
    }

    @ViewBuilder private func button(_ plan: Offering.Item, product: StoreProduct?) -> some View {
        // What's drawn is `Offering.draw`, the rule vectors/offering-buy.json pins: Current plan, no button, or Choose.
        let drawn = offering.draw(plan)
        if drawn == .current {
            Text(Words.Plans.current).scaledFont(15, weight: .semibold).foregroundColor(Theme.ok)
                .accessibilityIdentifier("plans.current.\(plan.id)")
        } else if drawn == .none {
            // Another store bills the plan: KIFF's line where it sent one, in the button's place.
            if offering.billedByAnother, let elsewhere = offering.billedElsewhere {
                Text(verbatim: elsewhere).scaledFont(13).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
            }
        } else if product != nil {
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
            .disabled(purchases.busy)
            .accessibilityIdentifier("plans.buy.\(plan.id)")
            Text(Words.Plans.cancelAnytime).scaledFont(12).foregroundColor(Theme.dim)
                .frame(maxWidth: .infinity)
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

// The per-1,000 figure lives with the cards, not in `Offering.swift`: that file is also compiled into the notification
// extension, which has neither `StoreProduct` nor the app's words.
extension Offering.Item {
    /// The price per 1,000 credits, worked out from the App Store's own price for this item, in its currency and the
    /// person's locale, rounded half up to that currency's minor unit (none for ¥ and ₩): nil without the App Store's price
    /// and currency, or without credits. KIFF sends no price on the App Store's channel, so this is the app's only figure.
    func perThousand(_ product: StoreProduct?, locale: Locale = .current) -> String? {
        guard let product, let price = product.price, let code = product.currencyCode, credits > 0 else { return nil }
        let money = NumberFormatter()
        money.numberStyle = .currency
        money.currencyCode = code
        money.locale = locale
        money.roundingMode = .halfUp
        guard let figure = money.string(from: (price * 1000 / Decimal(credits)) as NSDecimalNumber) else { return nil }
        return Words.Plans.perThousand(price: figure, thousand: Offering.thousand(locale))
    }
}

extension Offering {
    /// "1,000" in the locale's own digits and grouping ("1 000", "১,০০০").
    static func thousand(_ locale: Locale = .current) -> String {
        let n = NumberFormatter()
        n.numberStyle = .decimal
        n.locale = locale
        return n.string(from: 1000) ?? "1,000"
    }
}
