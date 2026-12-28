import SwiftUI

/// Buying credits: the packs of credits KIFF sells, which never expire, at the App Store's
/// price. Offered where tafs cloud's balance says so (`buy.packs`).
struct BuyCreditsView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        BuyCreditsContent(purchases: model.purchases, done: { dismiss() }).environmentObject(model)
    }

    static var title: String { Words.Usage.buy }
    static var explain: String { Words.Billing.packAddsCreditsOnceNever }
    /// What credits buy, above what packs are for.
    static var creditsBuy: String { Words.Billing.creditsBuy }
}

private struct BuyCreditsContent: View {
    @EnvironmentObject private var model: AppModel
    @ObservedObject var purchases: Purchases
    let done: () -> Void

    var body: some View {
        NavStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    // What credits buy, then what packs are for.
                    Text(BuyCreditsView.creditsBuy)
                        .scaledFont(15).foregroundColor(Theme.soft)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(BuyCreditsView.explain)
                        .scaledFont(15).foregroundColor(Theme.soft)
                        .fixedSize(horizontal: false, vertical: true)
                    ForEach(model.offeredPacks) { pack in
                        // The whole row buys, not only its price: one tap target, read as one button
                        // ("500 credits, 12,49 €"), and off until the App Store has priced it.
                        let price = purchases.products[pack.appleProduct]?.displayPrice
                        Button {
                            Task {
                                await model.buyPack(pack)
                                if model.planMessage == nil { done() }
                            }
                        } label: {
                            Panel {
                                HStack(alignment: .center, spacing: 12) {
                                    Text(pack.line).scaledFont(16, weight: .semibold).foregroundColor(Theme.ink)
                                        .fixedSize(horizontal: false, vertical: true)
                                    Spacer()
                                    Text(price ?? "…").scaledFont(15, weight: .semibold).foregroundColor(Theme.amberText)
                                }
                            }
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityElement(children: .combine)
                        .accessibilityAddTraits(.isButton)
                        .confirming()
                        .disabled(price == nil || purchases.busy)
                    }
                    if purchases.confirming {
                        ConfirmingPurchaseLine()
                    } else if let message = model.planMessage {
                        Text(message).scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                    }
                    Button(Words.Usage.restorePurchases) { Task { await model.restorePurchases() } }
                        .scaledFont(14).foregroundColor(Theme.soft)
                        .disabled(purchases.busy)
                }
                .padding(16)
            }
            .screenBackground()
            .navigationTitle(BuyCreditsView.title)
            .inlineTitle()
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(Words.Common.close) { done() }.keyboardShortcut(.cancelAction) } }
        }
    }
}

/// Asking an admin, with a reason, for someone who doesn't manage billing (docs/accounts.md ›
/// The balance): on Company to raise the spend limit, on Solo for a pack.
struct AskAdminView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    /// `true` asks for a raise, `false` for a pack; nil asks for nothing.
    let raise: Bool?
    @State private var pack: String?
    @State private var reason = ""
    @State private var sending = false

    var body: some View {
        NavStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text(raise == true ? Self.forRaise : Self.forPack)
                        .scaledFont(15).foregroundColor(Theme.soft)
                        .fixedSize(horizontal: false, vertical: true)
                    if raise == false {
                        Panel {
                            Eyebrow(text: Words.Usage.Requests.whichPack)
                            ForEach(model.offeredPacks) { p in
                                Button { pack = p.id } label: {
                                    HStack {
                                        Text(p.line).scaledFont(15).foregroundColor(Theme.ink)
                                        Spacer()
                                        Image(systemName: pack == p.id ? "checkmark.circle.fill" : "circle")
                                            .foregroundColor(pack == p.id ? Theme.amber : Theme.dim)
                                    }
                                    .contentShape(Rectangle())
                                }
                                .buttonStyle(.drivablePlain)
                            }
                        }
                    }
                    Panel {
                        Eyebrow(text: Words.Usage.Requests.whyOptional)
                        DriveField(Words.Billing.whatCredits, text: $reason)
                            .scaledFont(15)
                    }
                    if let message = model.planMessage {
                        Text(message).scaledFont(14).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
                    }
                    Button(sending ? Words.Usage.Requests.asking : Words.Usage.Requests.ask) {
                        guard let raise else { return }
                        let chosen = model.offeredPacks.first { $0.id == pack }
                        guard raise || chosen != nil else { return }
                        sending = true
                        Task {
                            let asked = await model.askAdmin(raise: raise, pack: chosen, reason: String(reason.prefix(500)))
                            sending = false
                            if asked { dismiss() }
                        }
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(raise == nil || (raise == false && pack == nil) || sending)
                }
                .padding(16)
            }
            .screenBackground()
            .navigationTitle(UsageView.askAdmin)
            .inlineTitle()
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(Words.Common.cancel) { dismiss() }.keyboardShortcut(.cancelAction) } }
        }
    }

    static var forRaise: String { Words.Billing.Ask.lineRaise }
    static var forPack: String { Words.Billing.Ask.linePack }
}

/// Declining a member's request, with a note they'll read.
struct DeclineRequestView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    let request: KIFFClient.PackRequest
    @State private var note = ""
    @State private var sending = false

    var body: some View {
        NavStack {
            VStack(alignment: .leading, spacing: 16) {
                Text(DeclineRequestView.question(request, in: model.usage))
                    .scaledFont(16, weight: .semibold).foregroundColor(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                Panel {
                    Eyebrow(text: Words.Usage.Requests.noteOptional)
                    DriveField(Words.Usage.Requests.noteHint, text: $note).scaledFont(15)
                }
                if let message = model.planMessage {
                    Text(message).scaledFont(14).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
                }
                Button(sending ? Words.Usage.Requests.declining : Words.Coach.Approval.decline) {
                    sending = true
                    Task {
                        let done = await model.declineRequest(request, note: String(note.prefix(500)))
                        sending = false
                        if done { dismiss() }
                    }
                }
                .buttonStyle(OutlineButtonStyle(color: Theme.no))
                .disabled(sending)
                Spacer()
            }
            .padding(16)
            .screenBackground()
            .navigationTitle(Words.Coach.Approval.decline)
            .inlineTitle()
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(Words.Common.cancel) { dismiss() }.keyboardShortcut(.cancelAction) } }
        }
    }
}

extension DeclineRequestView {
    /// "Decline the request to raise the spend limit?", "Decline the request for Rayo?"
    static func question(_ r: KIFFClient.PackRequest, in u: KIFFClient.Usage?) -> String {
        r.kind == "raise" ? Words.Billing.Request.declineRaiseTitle : Words.Billing.Request.declinePackTitle(pack: "\(UsageView.packLine(r.pack, in: u))")
    }
}

/// The plans to choose, through the App Store: KIFF's offering as the plan cards (`PlanCards`), the only plan page there
/// is, also opened from Home. With no offering read yet, or a first read that failed, `PlansUnread` in their place.
struct SoloView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        SoloContent(purchases: model.purchases).environmentObject(model)
    }
}

private struct SoloContent: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var purchases: Purchases

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                // A plan the App Store took: the confirmation in the plans' place, and Done closes both (Android's sheet).
                if let confirm = model.purchaseConfirm {
                    PurchaseConfirmView(confirm: confirm, offering: model.offering) {
                        model.dismissPurchaseConfirm()
                        dismiss()
                    }
                } else if let offering = model.offering, !offering.plans.isEmpty {
                    // A refresh that failed keeps these plans, and says so above them, with Read again.
                    if model.offeringError != nil { PlansUnread().accessibilityIdentifier("plans.readFailed") }
                    // Bought: the confirmation takes the page (`purchaseConfirm`), so nothing more to do here.
                    PlanCards(purchases: purchases, offering: offering) {}
                    PlanLegalLinks()
                } else {
                    PlansUnread()
                }
                PlanPurchaseNote(purchases: purchases)
            }
            .padding(16)
        }
        .screenBackground()
        .task { if model.offering == nil { await model.refreshUsage() } }
        .navigationTitle(Words.Usage.choosePlan)
        .inlineTitle()
    }
}

/// In the plan cards' place when there are none to draw: KIFF's own line when its offering lists no plan here
/// (`words.none`); why the read failed, with Read again; or, before the first read ends, a spinner. Never an older plan
/// page (one view everywhere).
struct PlansUnread: View {
    @EnvironmentObject private var model: AppModel
    @State private var reading = false

    var body: some View {
        Panel {
            VStack(alignment: .leading, spacing: 10) {
                if let offering = model.offering, offering.plans.isEmpty, model.offeringError == nil {
                    if let none = offering.words.none {
                        Text(verbatim: none).scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                            .accessibilityIdentifier("plans.none")
                    }
                } else if let why = model.offeringError {
                    Text(why).scaledFont(14).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
                    Button(Words.Usage.readAgain) {
                        reading = true
                        Task { await model.refreshUsage(); reading = false }
                    }
                    .buttonStyle(OutlineButtonStyle())
                    .disabled(reading)
                    .accessibilityIdentifier("plans.readAgain")
                } else {
                    ProgressView().frame(maxWidth: .infinity)
                }
            }
        }
        .accessibilityIdentifier("plans.unread")
    }
}

/// Under any plan's button: while a purchase is confirmed, that it is; then what a purchase that didn't finish says
/// (`AppModel.planMessage`: pending, cancelled, not recorded); and Restore purchases.
struct PlanPurchaseNote: View {
    @EnvironmentObject private var model: AppModel
    @ObservedObject var purchases: Purchases

    var body: some View {
        if purchases.confirming {
            ConfirmingPurchaseLine()
        } else if let message = model.planMessage {
            Text(message).scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
        }
        Button(Words.Usage.restorePurchases) { Task { await model.restorePurchases() } }
            .scaledFont(14).foregroundColor(Theme.soft)
            .disabled(purchases.busy)
    }
}

/// The Terms of Use and Privacy Policy under any page that sells a plan (App Review 3.1.2).
struct PlanLegalLinks: View {
    var body: some View {
        HStack(spacing: 16) {
            Link(Legal.label(Words.Billing.termsUse), destination: Legal.terms)
            Link(Legal.label(Words.Settings.privacyPolicy), destination: Legal.privacy)
        }
        .scaledFont(13)
        .foregroundColor(Theme.soft)
    }
}

extension SoloView {
    /// One plan's own terms sentence: its free trial when this person can have it, then its period and the App Store's
    /// price, naming the plan as KIFF names it ("Solo Plus is a subscription of one month at €49.99…").
    static func sentence(_ p: StoreProduct, plan: String) -> String {
        let period = p.subscription?.period ?? Words.Usage.month
        var lines: [String] = []
        if let trial = p.subscription?.freeTrial {
            lines.append(Words.Billing.Solo.freeThen(trial: "\(trial)", price: "\(p.displayPrice)", period: "\(period)"))
        }
        lines.append(Words.Billing.planSubscriptionOneChargedYour(plan: plan, period: "\(period)", price: "\(p.displayPrice)", period2: "\(period)"))
        return lines.joined(separator: " ")
    }

    /// A plan's terms: its sentence, and how to cancel.
    static func terms(_ p: StoreProduct, plan: String) -> String {
        sentence(p, plan: plan) + " " + Words.Billing.cancelAnyTimeLeastDay
    }

    /// The subscription paragraph, once under the cards (App Review 3.1.2): each priced plan's own sentence, in the cards'
    /// order, then how to cancel, once.
    static func terms(_ plans: [(plan: String, product: StoreProduct)]) -> String? {
        guard !plans.isEmpty else { return nil }
        return (plans.map { sentence($0.product, plan: $0.plan) } + [Words.Billing.cancelAnyTimeLeastDay]).joined(separator: " ")
    }
}

/// After a plan bought (design/purchase-confirm-mockup, frames 2 and 3, as Android's `PurchaseConfirmContent`). It
/// confirms the purchase and nothing else: Done closes it with Choose a plan, and opens no other step.
/// - **Frame 2**, once KIFF's offering marks the bought plan as the account's: a tick, "You're on {plan}" by KIFF's name for
///   it, KIFF's credits line for it, "They start today." and Done. Never more than was bought, and no price.
/// - **Frame 3**, until then: "Almost there" and the App Store's line, while it reads KIFF's plan again
///   (`AppModel.awaitPurchaseConfirmed`); it turns into frame 2 in place. A purchase Apple still holds, or a move at the
///   renewal, says so in its own words instead and isn't read again. When the reads run out and KIFF still doesn't read
///   the plan as the account's, it says so, with Try again, which reads again from the start.
struct PurchaseConfirmView: View {
    @EnvironmentObject private var model: AppModel
    let confirm: PurchaseConfirm
    let offering: Offering?
    let done: () -> Void

    var body: some View {
        let plan = offering?.items.first { $0.id == confirm.item }
        let confirmed = !confirm.waiting && confirm.words == nil && plan != nil
        VStack(spacing: 10) {
            if confirmed, let plan {
                Image(systemName: "checkmark").scaledFont(28, weight: .bold).foregroundColor(.white)
                    .frame(width: 56, height: 56).background(Circle().fill(Theme.ok))
                    .accessibilityHidden(true)
                Text(Words.Billing.confirmedTitle(plan: plan.name)).scaledFont(22, weight: .bold).foregroundColor(Theme.ink)
                    .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                if !plan.line.isEmpty {
                    Text(plan.line).scaledFont(15).foregroundColor(Theme.soft).multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Text(Words.Billing.confirmedStart).scaledFont(15).foregroundColor(Theme.soft).multilineTextAlignment(.center)
                Button(Words.Common.done, action: done).buttonStyle(PrimaryButtonStyle())
                    .accessibilityIdentifier("purchase-done")
            } else {
                if confirm.reads { ProgressView() }
                Text(Words.Billing.almostTitle).scaledFont(22, weight: .bold).foregroundColor(Theme.ink)
                    .multilineTextAlignment(.center)
                Text(confirm.words ?? (confirm.notAdded ? Words.Billing.notAddedPlay : Words.Billing.almostAppStore))
                    .scaledFont(15).foregroundColor(Theme.soft).multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                if confirm.notAdded {
                    Button(Words.Common.tryAgain) { model.checkPurchaseAgain() }.buttonStyle(PrimaryButtonStyle())
                        .accessibilityIdentifier("purchase-try-again")
                }
                Button(Words.Common.done, action: done).buttonStyle(OutlineButtonStyle())
                    .accessibilityIdentifier("purchase-done")
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 12)
        .accessibilityIdentifier(confirmed ? "purchase-confirmed" : "purchase-waiting")
        // Read again while it waits on KIFF's offering alone; Try again starts the reads over.
        .task(id: confirm) { if confirm.reads { await model.awaitPurchaseConfirmed() } }
    }
}

/// "Confirming the purchase…", from the App Store's confirmation until KIFF has it (kiff/tafs#2189): a spinner and the
/// shared words, in place of the plan's message, while every purchase control waits.
struct ConfirmingPurchaseLine: View {
    var body: some View {
        HStack(spacing: 8) {
            ProgressView()
            Text(Words.Billing.confirmingPurchase).scaledFont(14).foregroundColor(Theme.soft)
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("confirming-purchase")
    }
}
