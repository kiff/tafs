import Foundation
import StoreKit
import UIKit

/// A product as the app shows it: its name and the price the App Store gives, and, for Solo,
/// its terms.
struct StoreProduct: Equatable {
    let id: String
    let displayName: String
    /// The App Store's price, in the person's currency ("$4.99").
    let displayPrice: String
    /// Solo only: how long a period is, and its free trial when this person can have it.
    var subscription: Terms? = nil
    /// The App Store's price as a number, and its currency (ISO 4217), for the per-1,000 figure; nil where the App Store
    /// didn't give them (the screenshots' samples), and then no such figure is shown.
    var price: Decimal? = nil
    var currencyCode: String? = nil

    struct Terms: Equatable {
        /// "month", "week", "year".
        let period: String
        /// "1 week" when this person can start with the free trial; nil otherwise.
        var freeTrial: String? = nil
    }
}

/// A purchase the App Store reported: Apple's signed transaction, and finishing it.
struct StorePurchase: Sendable {
    let id: UInt64
    let productID: String
    /// The transaction as Apple signed it (its JWS): what KIFF verifies.
    let signed: String
    let finish: @Sendable () async -> Void
}

/// How a purchase ended.
enum PurchaseOutcome: Equatable {
    /// Bought and recorded by KIFF.
    case done
    /// The person cancelled.
    case cancelled
    /// Waiting on something outside the app (Ask to Buy, a payment check): it arrives later.
    case pending
    /// Bought, but KIFF hasn't recorded it yet: it's sent again at the next launch.
    case notRecorded(String)
    /// KIFF refused it for good, such as a test purchase on a real account: finished,
    /// with nothing added. The text is what the person reads.
    case notAdded(String)
    /// KIFF can't add it, and a retry won't change that, though the person paid: kept
    /// unfinished for support to sort out. The text is what the person reads.
    case needsSupport(String)
    /// The App Store couldn't sell it.
    case failed(String)
    /// A restore that found nothing to send: this Apple account bought nothing here.
    case nothingToRestore
}

/// After a plan bought in Choose a plan (design/purchase-confirm-mockup, as Android's `PurchaseConfirm`): `item`, KIFF's
/// offered plan by its id. `waiting` until KIFF's offering marks it `current` (frame 3), then frame 2. `words`: a purchase
/// Apple still holds (Ask to Buy), or a move at the renewal in KIFF's own line for it; that confirmation stays frame 3 and
/// isn't read again. `notAdded`: the reads ran out with KIFF not reading the plan as the account's; frame 3 says so, with
/// Try again.
struct PurchaseConfirm: Equatable {
    let item: String
    var waiting: Bool
    var words: String? = nil
    var notAdded = false

    /// Whether it's read again: frame 3 on KIFF's offering alone, never in its own words, never once the reads ran out.
    var reads: Bool { waiting && words == nil && !notAdded }
}

/// The App Store, as the app uses it. `AppStore` is StoreKit's; tests use their own.
@MainActor
protocol StoreFront: AnyObject {
    func products(_ ids: [String]) async throws -> [StoreProduct]
    /// Buys a product for the account `accountToken` names. Nil when cancelled or pending.
    func purchase(_ id: String, accountToken: UUID) async throws -> (StorePurchase?, pending: Bool)
    /// Purchases the App Store reports while the app runs: renewals, refunds, Ask to Buy,
    /// purchases made on another device.
    func updates() -> AsyncStream<StorePurchase>
    /// Purchases not finished yet, such as one KIFF didn't record before the app closed.
    func unfinished() async -> [StorePurchase]
    /// Brings back this Apple account's purchases: Solo while it's active, and any not
    /// finished.
    func restore() async throws -> [StorePurchase]
    /// Each time the App Store's storefront changes while the app runs (another country, or
    /// the sandbox account a TestFlight build buys with), its id.
    func storefronts() -> AsyncStream<String>
    /// Whether the Apple Account signed in here holds a verified, unrevoked subscription to `product` bought for the
    /// account `accountToken` names (`Transaction.currentEntitlements`, its `appAccountToken`): before a plan change, so
    /// another Apple Account never starts a second subscription beside the one that bills.
    func holds(_ product: String, accountToken: UUID) async -> Bool
    /// Whether this Apple Account holds any of the app's subscriptions now, active, or cancelled with time left, or with
    /// a change scheduled (`Transaction.currentEntitlements`), for any account: then Manage is always drawn.
    func holdsAnySubscription() async -> Bool
}

extension StoreFront {
    func storefronts() -> AsyncStream<String> { AsyncStream { $0.finish() } }
    func holdsAnySubscription() async -> Bool { false }
}

/// Buying Solo and task packs in the app, through the App Store.
///
/// Every purchase carries the account's `appAccountToken`, read from KIFF, so KIFF knows
/// which account it is for. Each purchase, whether made here, reported later or restored,
/// is sent to KIFF, and finished only after KIFF has recorded it: one that isn't recorded
/// stays with the App Store and is sent again at the next launch.
@MainActor
final class Purchases: ObservableObject {
    @Published private(set) var products: [String: StoreProduct] = [:]
    @Published private(set) var buying: String?
    /// From the App Store's confirmation until KIFF has recorded the purchase and the account is read again
    /// (kiff/tafs#2189): the page says it's confirming, and no other purchase or Restore can start meanwhile.
    @Published private(set) var confirming = false
    /// A Restore under way: no purchase starts meanwhile either.
    @Published private(set) var restoring = false

    /// Whether a purchase, its confirming or a Restore is under way: every purchase control waits.
    var busy: Bool { buying != nil || confirming || restoring }

    private let front: StoreFront
    /// Sends a signed purchase to KIFF, with the request it answers.
    var record: (@MainActor (String, String?) async throws -> Void)?
    /// Called once KIFF has recorded a purchase, so the screens read the account again.
    var recorded: (@MainActor () async -> Void)?
    private var listening: Task<Void, Never>?
    private var watchingStorefront: Task<Void, Never>?
    /// Every product the app asked for, so a change of storefront reads them all again.
    private var known: [String] = []
    /// The screenshots' sample products: never read from the App Store or dropped.
    private var samples: Set<String> = []

    init(front: StoreFront = AppStoreFront()) {
        self.front = front
    }

    /// The app's launch listens to the App Store: always, except in the screenshot sample, which every UI test
    /// launches. The sample shows its own products (`showSample`) and buys nothing, and on a simulator with no Apple Account
    /// the App Store's listeners raise springboard's "Sign in to Apple Account" in the middle of a test.
    /// A person can't turn the sample on in a shipped app: `screenshots` is only ever set by a launch argument, which only
    /// Xcode or a test passes, so a real buyer's app always listens to `Transaction.updates`.
    func startAtLaunch(screenshots: Bool) {
        guard !screenshots else { return }
        start()
    }

    /// Listens for purchases the App Store reports, from launch: each is sent to KIFF as it
    /// comes.
    func start() {
        guard listening == nil else { return }
        let stream = front.updates()
        listening = Task { [weak self] in
            for await p in stream {
                guard let self else { return }
                _ = await self.deliver(p, requestID: nil)
            }
        }
        let fronts = front.storefronts()
        watchingStorefront = Task { [weak self] in
            for await _ in fronts {
                guard let self else { return }
                await self.storefrontChanged()
            }
        }
    }

    /// Sends the purchases not finished yet: once signed in, at each launch and sign-in.
    func sendUnfinished() async {
        for p in await front.unfinished() { _ = await deliver(p, requestID: nil) }
    }

    func stop() {
        listening?.cancel()
        listening = nil
        watchingStorefront?.cancel()
        watchingStorefront = nil
    }

    /// Shows these products as the App Store's, for the screenshots of the purchase screens:
    /// a simulator has no App Store to read prices from.
    func showSample(_ list: [StoreProduct]) {
        for p in list { products[p.id] = p; samples.insert(p.id) }
    }

    /// Reads the products' names and prices from the App Store, every time: Plan & usage reads
    /// them as it opens, so a price is never one kept from another storefront. The price shown
    /// must be the one Apple's sheet will charge (App Review 3.1.2): on 26 Nov a TestFlight iPad
    /// showed "9,99 $US" read under one storefront while the sheet said "12,49 €" under another.
    func load(_ ids: [String]) async {
        for id in ids where !known.contains(id) { known.append(id) }
        let wanted = ids.filter { !samples.contains($0) }
        guard !wanted.isEmpty, let read = try? await front.products(wanted) else { return }
        // A product the App Store no longer returns is dropped, never shown at an earlier read's price.
        let returned = Set(read.map(\.id))
        for id in wanted where !returned.contains(id) { products[id] = nil }
        for p in read { products[p.id] = p }
    }

    /// The storefront changed: every price shown is dropped at once, so none from the old one
    /// is ever offered, and read again in the new one. A product it doesn't sell stays unpriced.
    func storefrontChanged() async {
        products = products.filter { samples.contains($0.key) }
        await load(known)
    }

    /// Whether this Apple Account holds any of the app's subscriptions (`StoreFront.holdsAnySubscription`), read with each
    /// Plan & usage read: Manage is drawn on it, whatever KIFF says the plan is, so a subscription the store bills can
    /// always be managed from the app (App Review 3.1.2).
    @Published private(set) var holdsSubscription = false

    func readSubscription() async {
        holdsSubscription = await front.holdsAnySubscription()
    }

    /// Whether this Apple Account holds the account's subscription to `product` (`StoreFront.holds`).
    func holds(_ product: String, accountToken: UUID) async -> Bool {
        await front.holds(product, accountToken: accountToken)
    }

    /// Buys a product for the account, answering a member's request when there is one.
    func buy(_ id: String, accountToken: UUID, requestID: String? = nil) async -> PurchaseOutcome {
        buying = id
        defer { buying = nil }
        do {
            let (purchase, pending) = try await front.purchase(id, accountToken: accountToken)
            guard let purchase else { return pending ? .pending : .cancelled }
            // Apple confirmed it: until KIFF has it and the account is read again, the page says so.
            confirming = true
            defer { confirming = false }
            return await deliver(purchase, requestID: requestID)
        } catch {
            return .failed(error.localizedDescription)
        }
    }

    /// Restores this Apple account's purchases and sends each to KIFF.
    func restore() async -> PurchaseOutcome {
        restoring = true
        defer { restoring = false }
        do {
            let found = try await front.restore()
            // Nothing came back: said as it is, never "Purchases restored."
            guard !found.isEmpty else { return .nothingToRestore }
            var outcome = PurchaseOutcome.done
            for p in found {
                switch await deliver(p, requestID: nil) {
                case .needsSupport(let why): outcome = .needsSupport(why)
                case .notRecorded(let why):
                    if case .needsSupport = outcome { break }
                    outcome = .notRecorded(why)
                case .notAdded(let why) where outcome == .done: outcome = .notAdded(why)
                default: break
                }
            }
            return outcome
        } catch {
            return .failed(error.localizedDescription)
        }
    }

    /// Sends a purchase to KIFF and finishes it once KIFF recorded it.
    func deliver(_ p: StorePurchase, requestID: String?) async -> PurchaseOutcome {
        guard let record else { return .notRecorded(Words.Billing.notSignedIn) }
        do {
            try await record(p.signed, requestID)
        } catch KIFFClient.KIFFError.server(403, "test_purchase", _) {
            // A test purchase (TestFlight, the sandbox) on an account that takes only real
            // ones: KIFF adds nothing, now or on a retry, so it's finished.
            await p.finish()
            return .notAdded(Self.testPurchase)
        } catch KIFFClient.KIFFError.server(403, "not_this_account", _) {
            // Another tafs account's purchase on this Apple ID: that account gets it from the
            // App Store's own notice, so this phone finishes it.
            await p.finish()
            return .notAdded(Self.anotherAccount)
        } catch KIFFClient.KIFFError.server(let status, let code, _)
                    where (status == 409 && code == "billed_elsewhere") || (status == 422 && code == "unknown_product") {
            // Paid for, but KIFF can't add it, and a retry won't change that: kept for support.
            return .needsSupport(Self.contactSupport)
        } catch {
            return .notRecorded(error.localizedDescription)
        }
        await p.finish()
        await recorded?()
        return .done
    }

    /// What the person reads when KIFF refused a test purchase.
    static var testPurchase: String { Words.Billing.testPurchaseCredits }
    /// What the person reads when the purchase is another tafs account's.
    static var anotherAccount: String { Words.Billing.anotherAccountAppleId }
    /// What the person reads when KIFF can't add what they paid for.
    static var contactSupport: String { Words.Billing.contactSupport }

    /// Opens the App Store's page for this Apple account's subscriptions.
    static func manageSubscriptions() async {
        if let scene = UIApplication.shared.connectedScenes.first(where: { $0.activationState == .foregroundActive }) as? UIWindowScene,
           (try? await AppStore.showManageSubscriptions(in: scene)) != nil {
            return
        }
        if let url = URL(string: "https://apps.apple.com/account/subscriptions") { _ = await UIApplication.shared.open(url) }
    }
}

/// StoreKit's App Store.
@MainActor
final class AppStoreFront: StoreFront {
    private var loaded: [String: Product] = [:]

    func products(_ ids: [String]) async throws -> [StoreProduct] {
        var out: [StoreProduct] = []
        for p in try await Product.products(for: ids) {
            loaded[p.id] = p
            var terms: StoreProduct.Terms?
            if let sub = p.subscription {
                terms = .init(period: Self.unit(sub.subscriptionPeriod.unit))
                if let intro = sub.introductoryOffer, intro.paymentMode == .freeTrial, await sub.isEligibleForIntroOffer {
                    terms?.freeTrial = Self.length(intro.period)
                }
            }
            out.append(StoreProduct(id: p.id, displayName: p.displayName, displayPrice: p.displayPrice, subscription: terms,
                                    price: p.price, currencyCode: p.priceFormatStyle.currencyCode))
        }
        return out
    }

    func purchase(_ id: String, accountToken: UUID) async throws -> (StorePurchase?, pending: Bool) {
        if loaded[id] == nil { _ = try await products([id]) }
        guard let product = loaded[id] else { throw StoreError.unavailable }
        switch try await product.purchase(options: [.appAccountToken(accountToken)]) {
        case .success(let result):
            guard let p = Self.purchase(result) else { throw StoreError.unverified }
            return (p, false)
        case .pending:
            return (nil, true)
        case .userCancelled:
            return (nil, false)
        @unknown default:
            return (nil, false)
        }
    }

    func storefronts() -> AsyncStream<String> {
        AsyncStream { continuation in
            let task = Task.detached {
                for await storefront in Storefront.updates { continuation.yield(storefront.id) }
                continuation.finish()
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }

    func updates() -> AsyncStream<StorePurchase> {
        AsyncStream { continuation in
            let task = Task.detached {
                for await result in Transaction.updates {
                    if let p = Self.purchase(result) { continuation.yield(p) }
                }
                continuation.finish()
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }

    func unfinished() async -> [StorePurchase] {
        var out: [StorePurchase] = []
        for await result in Transaction.unfinished {
            if let p = Self.purchase(result) { out.append(p) }
        }
        return out
    }

    func restore() async throws -> [StorePurchase] {
        try await AppStore.sync()
        var out: [StorePurchase] = []
        for await result in Transaction.currentEntitlements {
            if let p = Self.purchase(result) { out.append(p) }
        }
        let seen = Set(out.map(\.id))
        out += await unfinished().filter { !seen.contains($0.id) }
        return out
    }

    /// A purchase StoreKit verified, with Apple's signed form for KIFF to verify again.
    func holds(_ product: String, accountToken: UUID) async -> Bool {
        for await result in Transaction.currentEntitlements {
            guard case .verified(let t) = result else { continue }
            if t.productID == product, t.appAccountToken == accountToken, t.revocationDate == nil { return true }
        }
        return false
    }

    func holdsAnySubscription() async -> Bool {
        for await result in Transaction.currentEntitlements {
            guard case .verified(let t) = result else { continue }
            if t.productType == .autoRenewable, t.revocationDate == nil { return true }
        }
        return false
    }

    nonisolated static func purchase(_ result: VerificationResult<Transaction>) -> StorePurchase? {
        guard case .verified(let t) = result else { return nil }
        return StorePurchase(id: t.id, productID: t.productID, signed: result.jwsRepresentation, finish: { await t.finish() })
    }

    nonisolated static func unit(_ u: Product.SubscriptionPeriod.Unit) -> String {
        switch u {
        case .day: return Words.Usage.day
        case .week: return Words.Usage.week
        case .month: return Words.Usage.month
        case .year: return Words.Usage.year
        @unknown default: return Words.Usage.period
        }
    }

    /// "1 week", "2 weeks".
    nonisolated static func length(_ p: Product.SubscriptionPeriod) -> String {
        switch p.unit {
        case .day: return Words.Billing.Length.days(count: p.value)
        case .week: return Words.Billing.Length.weeks(count: p.value)
        case .month: return Words.Billing.Length.months(count: p.value)
        case .year: return Words.Billing.Length.years(count: p.value)
        @unknown default: return "\(p.value) \(unit(p.unit))"
        }
    }

    enum StoreError: LocalizedError {
        case unavailable, unverified
        var errorDescription: String? {
            switch self {
            case .unavailable: return Words.Connect.appStoreDoesNotOffer
            case .unverified: return Words.Billing.appStoreCouldNotConfirm
            }
        }
    }
}
