import Combine
import XCTest
@testable import Tafs

/// "You're connected" and the cards after it: the first run, once per device, raised in the same step that shows Home,
/// never seconds later over a Home already in use (the owner on the iPad, 3 Dec; PM 00:41).
@MainActor
final class FirstRunTests: XCTestCase {
    private func defaults() throws -> UserDefaults {
        let name = "tafs.first-run-tests.\(UUID().uuidString)"
        addTeardownBlock { UserDefaults().removePersistentDomain(forName: name) }
        return try XCTUnwrap(UserDefaults(suiteName: name))
    }

    private func model(_ defaults: UserDefaults) -> AppModel {
        StubProtocol.responses = [:]; StubProtocol.sent = []; StubProtocol.thenRespond = [:]
        let config = URLSessionConfiguration.ephemeral; config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let model = AppModel(signer: StubSigner(), kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
                             cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session))
        model.onboardingDefaults = defaults
        return model
    }

    /// Once per device: neither mark, it shows; either mark (a device that saw the cards before this mark), it doesn't.
    func testItCelebratesOnlyWhereNothingWasSeen() throws {
        let d = try defaults()
        XCTAssertTrue(Onboarding.celebrates(defaults: d))
        d.set(true, forKey: Onboarding.cardsSeenKey)
        XCTAssertFalse(Onboarding.celebrates(defaults: d), "the cards seen here before: Home at once")
        let e = try defaults()
        e.set(true, forKey: Onboarding.connectedSeenKey)
        XCTAssertFalse(Onboarding.celebrates(defaults: e))
    }

    /// The first sign-in raises it as Home shows, before anything loads; a later sign-in, even as someone else, goes
    /// straight to Home.
    func testTheFirstSignInRaisesItWithHomeAndALaterOneDoesnt() async throws {
        let d = try defaults()
        let model = model(d)
        // Each change of either, with the other as it stood: the first one with Home up says whether it was already raised.
        var seen: [(AppModel.Mode, Bool)] = []
        let watch = Publishers.CombineLatest(model.$mode, model.$justConnected).sink { seen.append(($0, $1)) }
        await model.useSession("synthetic-session", tenant: "t_01")
        watch.cancel()
        let home = try XCTUnwrap(seen.first { $0.0 == .kiff })
        XCTAssertTrue(home.1, "up with Home, not after the loading")
        XCTAssertTrue(d.bool(forKey: Onboarding.connectedSeenKey), "marked as it's raised")

        model.justConnected = false
        await model.useSession("synthetic-session-2", tenant: "t_02")
        XCTAssertFalse(model.justConnected, "a later sign-in on this device: Home at once")
    }
}
