import XCTest
@testable import Tafs

/// Why an install didn't finish shows next to Finish (as on Android): with a version switch under
/// way, Versions draws its error right under Finish and Cancel, not under the list where it was
/// often below the fold; not while Finish is working; and never twice.
final class SwitchErrorTests: XCTestCase {
    func testTheReasonShowsUnderFinishWhileASwitchIsUnderWay() {
        let why = "Its check reads list_client_invoices, which no connection reaches."
        let placed = VersionsPanel.errorPlacement(switching: true, working: false, error: why)
        XCTAssertEqual(placed.underFinish, why)
        XCTAssertNil(placed.underList, "the reason would show twice")
    }

    func testNotWhileFinishIsWorking() {
        let placed = VersionsPanel.errorPlacement(switching: true, working: true, error: "an earlier reason")
        XCTAssertNil(placed.underFinish)
        XCTAssertNil(placed.underList)
    }

    func testWithNoSwitchTheErrorStaysUnderTheList() {
        let placed = VersionsPanel.errorPlacement(switching: false, working: false, error: "Versions couldn't be read.")
        XCTAssertNil(placed.underFinish)
        XCTAssertEqual(placed.underList, "Versions couldn't be read.")
    }

    func testNothingWithoutAnError() {
        let placed = VersionsPanel.errorPlacement(switching: true, working: false, error: nil)
        XCTAssertNil(placed.underFinish)
        XCTAssertNil(placed.underList)
    }
}
