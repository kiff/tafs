import XCTest
@testable import Tafs

/// The count of held calls this build can't read (docs/approvals.md, "Where held calls come from") is the account's, so it
/// goes with the account: signing out and starting the sample leave Needs you with no unread line, and free to say nothing
/// is waiting. The same as Android's `RefreshTest`.
@MainActor
final class HeldUnreadTests: XCTestCase {
    private func stubbedSession() -> URLSession {
        StubProtocol.responses = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        return URLSession(configuration: config)
    }

    override func tearDown() {
        Keychain.delete(AppModel.tokenAccount)
        super.tearDown()
    }

    func testTheUnreadCountGoesWithTheAccountOnSignOutAndInTheSample() async throws {
        let session = stubbedSession()
        let model = AppModel(signer: StubSigner(),
                             kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
                             cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session))
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([HomeJSON.rae]))
        // One call of a shape this build doesn't read (a limit that isn't a number): left out of Needs you, and counted.
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] =
            (200, #"{"exceptions":[{"id":"ce_new","subject":"rae-k3f9","action":"create_refund","entity_id":"call_1","status":"held","#
                + #""created_at":"2026-12-05T11:04:00Z","breaches":[{"outcome":"limit_reached","quantity":"count","limit":"ten"}]}]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[{"id":"depl_1","name":"Rae","job":"refunds","kiff_agent":"rae-k3f9","status":"active"}]}"#)
        StubProtocol.responses["GET /v1/me/usage"] = (200, PurchasesTests.read)
        await model.useSession("kiff_dev_x")
        XCTAssertEqual(model.heldUnread, 1)

        _ = await model.signOut()
        XCTAssertEqual(model.heldUnread, 0, "signed out: no account's count")

        await model.startSample()
        XCTAssertEqual(model.heldUnread, 0, "the sample never reads KIFF")
        XCTAssertFalse(model.held.contains { $0.kiffID == "ce_new" })
    }
}
