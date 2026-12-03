import SwiftUI

/// App 1.2's plan cards (the owner's mockup, 3 Dec): KIFF's offering drawn as given. On a phone, one card at a time,
/// switched with the plans' names at the top or a swipe, with dots under it, opening on KIFF's featured plan. On a wide
/// screen, the cards side by side, the featured one outlined with the only filled button. Every line is KIFF's or the
/// App Store's; the app adds the fixed labels and the per-1,000 figure it works out from the App Store's own price.
struct PlanCards: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.horizontalSizeClass) private var sizeClass
    @ObservedObject var purchases: Purchases
    let offering: Offering
    /// After a plan is bought and KIFF reads it.
    let bought: () -> Void
    /// On a phone, cards swiped in pages, each scrolling on its own (the purchase page). False inside a page that scrolls
    /// already (Plan & usage): the plans' names switch one card, drawn at its full height, so only the page scrolls.
    var paged = true
    @State private var open: String?

    var body: some View {
        let plans = offering.plans
        VStack(alignment: .leading, spacing: 16) {
            if sizeClass == .regular {
                HStack(alignment: .top, spacing: 12) {
                    // The selected card is outlined with the filled button: KIFF's featured plan until a tap anywhere on
                    // another card selects that one (the owner, 3 Dec: every card is live, never only the featured one).
                    ForEach(plans) { plan in
                        let selected = plan.id == (open ?? offering.opening?.id)
                        card(plan, outlined: selected)
                            .contentShape(Rectangle())
                            .onTapGesture { open = plan.id }
                            .accessibilityAddTraits(selected ? [.isSelected] : [])
                    }
                }
            } else {
                Picker(Words.Usage.choosePlan, selection: Binding(get: { open ?? offering.opening?.id ?? "" }, set: { open = $0 })) {
                    ForEach(plans) { plan in Text(verbatim: plan.name).tag(plan.id) }
                }
                .pickerStyle(.segmented)
                .accessibilityIdentifier("plans.switch")
                if !paged, let shown = plans.first(where: { $0.id == (open ?? offering.opening?.id) }) ?? plans.first {
                    card(shown, outlined: false)
                } else {
                    TabView(selection: Binding(get: { open ?? offering.opening?.id ?? "" }, set: { open = $0 })) {
                        ForEach(plans) { plan in
                            ScrollView { card(plan, outlined: false).padding(.bottom, 28) }.tag(plan.id)
                        }
                    }
                    .tabViewStyle(.page(indexDisplayMode: .always))
                    .indexViewStyle(.page(backgroundDisplayMode: .always))
                    .frame(minHeight: 520)
                }
            }
            if let line = offering.words.renews {
                Text(verbatim: line).scaledFont(13).foregroundColor(Theme.dim).fixedSize(horizontal: false, vertical: true)
            }
            // The price per 1,000 credits, off the cards: one line per priced plan, to compare them.
            let compare = plans.compactMap { plan in plan.perThousand(priced(plan)).map { "\(plan.name) · \($0)" } }
            if !compare.isEmpty {
                VStack(alignment: .leading, spacing: 2) {
                    ForEach(compare, id: \.self) { Text(verbatim: $0).scaledFont(13).foregroundColor(Theme.dim) }
                }
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("plans.compare")
            }
            // The subscription paragraph, once under the cards (App Review 3.1.2): each plan sold here, its period and
            // price, that it renews until cancelled, then how to cancel. Each card keeps its price and period by its button.
            if let terms = SoloView.terms(plans.filter { offering.draw($0) == .choose }.compactMap { plan in priced(plan).map { (plan: plan.name, product: $0) } }) {
                Text(terms).scaledFont(13).foregroundColor(Theme.dim).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("plans.terms")
            }
        }
    }

    /// The App Store's product for a plan, once it has priced it.
    private func priced(_ plan: Offering.Item) -> StoreProduct? { plan.product.flatMap { purchases.products[$0] } }

    /// One plan: name and badge, who it's for, the App Store's price, its credits with the bar to scale and the price per
    /// 1,000, what's included, and its button: Choose where KIFF says it can be bought here, Current plan on the account's,
    /// and KIFF's billed-elsewhere line in the buttons' place when another store bills the plan.
    @ViewBuilder private func card(_ plan: Offering.Item, outlined: Bool) -> some View {
        let product = priced(plan)
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(verbatim: plan.name).scaledFont(20, weight: .bold, design: .rounded, relativeTo: .title3).foregroundColor(Theme.ink)
                if let badge = plan.badge {
                    Text(verbatim: badge).scaledFont(12, weight: .semibold).foregroundColor(Theme.amberText)
                        .padding(.horizontal, 8).padding(.vertical, 3)
                        .background(Capsule().fill(Theme.amber.opacity(0.15)))
                }
            }
            if let who = plan.who {
                Text(verbatim: who).scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
            }
            if let product {
                // The price on one line, never broken ("$45.0 / 0" in three columns): scaled down to fit instead.
                Text(verbatim: product.displayPrice).scaledFont(26, weight: .bold, design: .rounded, relativeTo: .title).foregroundColor(Theme.ink)
                    .lineLimit(1).minimumScaleFactor(0.5)
                    .accessibilityIdentifier("plans.price.\(plan.id)")
                if let perMonth = offering.words.perMonth {
                    Text(verbatim: perMonth).scaledFont(13).foregroundColor(Theme.dim).fixedSize(horizontal: false, vertical: true)
                }
            }
            Text(verbatim: plan.line).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
            if let share = plan.barPercent { Meter(fraction: Double(share) / 100) }
            if !plan.included.isEmpty {
                Eyebrow(text: Words.Plans.whatYouGet)
                ForEach(Array(plan.included.enumerated()), id: \.offset) { _, line in
                    Label { Text(verbatim: line).scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true) }
                        icon: { Image(systemName: "checkmark").foregroundColor(Theme.ok) }
                }
            }
            button(plan, product: product, filled: sizeClass != .regular || outlined)
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.panel)
        .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(outlined ? Theme.amber : Theme.line, lineWidth: outlined ? 2 : 1))
        .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
        .accessibilityIdentifier("plans.card.\(plan.id)")
    }

    @ViewBuilder private func button(_ plan: Offering.Item, product: StoreProduct?, filled: Bool) -> some View {
        // What's drawn is `Offering.draw`, the rule vectors/offering-buy.json pins: Current plan, no button, or Choose.
        let drawn = offering.draw(plan)
        if drawn == .current {
            Text(Words.Plans.current).scaledFont(15, weight: .semibold).foregroundColor(Theme.ok)
                .accessibilityIdentifier("plans.current.\(plan.id)")
        } else if drawn == .none {
            // Another store bills the plan: KIFF's line where it sent one, in the buttons' place.
            if offering.billedByAnother, let elsewhere = offering.billedElsewhere {
                Text(verbatim: elsewhere).scaledFont(13).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
            }
        } else if let product {
            let title = Words.Plans.choosePrice(plan: plan.name, price: product.displayPrice)
            // The free trial beside Choose, where the App Store gives this person one, as the earlier page did.
            if let trial = Self.trialLine(product) {
                Text(trial).scaledFont(15).foregroundColor(Theme.ok).fixedSize(horizontal: false, vertical: true)
            }
            // The whole title, wrapped onto a second line rather than cut ("Choose Solo Plus · $4…").
            let label = Text(title).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
            Group {
                if filled {
                    Button { choose(plan) } label: { label }.buttonStyle(PrimaryButtonStyle())
                } else {
                    Button { choose(plan) } label: { label }.buttonStyle(OutlineButtonStyle())
                }
            }
            .confirming()
            .disabled(purchases.busy)
            .accessibilityIdentifier("plans.buy.\(plan.id)")
            // Beside its button, the plan's own price and period (App Review 3.1.2); its full terms are the paragraph under
            // the cards.
            Text(Words.Billing.pricePer(price: product.displayPrice, period: product.subscription?.period ?? Words.Usage.month))
                .scaledFont(13).foregroundColor(Theme.dim).fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("plans.period.\(plan.id)")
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
