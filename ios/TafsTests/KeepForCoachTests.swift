import XCTest
@testable import Tafs

/// Words said for Coach by voice or in the car join what's in Coach's box; they never replace it.
@MainActor
final class KeepForCoachTests: XCTestCase {
    func testAddsUnderTheDraft() {
        let model = AppModel(signer: StubSigner())
        model.keepForCoach("make the refund limit 50")
        XCTAssertEqual(model.setupDraft, "make the refund limit 50")

        model.setupDraft = "typed on the phone  "
        model.keepForCoach(" and ask first on weekends ")
        XCTAssertEqual(model.setupDraft, "typed on the phone\nand ask first on weekends")

        model.keepForCoach("   ")
        XCTAssertEqual(model.setupDraft, "typed on the phone\nand ask first on weekends", "nothing said changes nothing")
    }
}
