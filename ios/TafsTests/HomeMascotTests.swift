import XCTest
@testable import Tafs

/// Home's list (the approved voice design, "Home, ten tafs"): each taf's row shows the still of the mascot in that taf's
/// state in the letter's place, never moving, on the phone's list and the iPad's sidebar alike.
@MainActor
final class HomeMascotTests: XCTestCase {
    private static let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        .appendingPathComponent("Tafs/Views")

    func testARowsMascotIsItsTafsState() {
        XCTAssertEqual(TalkButton.face(.working), .working)
        XCTAssertEqual(TalkButton.face(.waiting), .needsYou)
        XCTAssertEqual(TalkButton.face(.idle), .idle)
        XCTAssertEqual(TalkButton.face(.paused), .idle)
        XCTAssertEqual(TalkButton.face(nil), .idle)
    }

    func testHomesListAndTheIPadsSidebarDrawTheStillNeverAMovingOne() throws {
        let home = try String(contentsOf: Self.views.appendingPathComponent("HomeView.swift"), encoding: .utf8)
        let split = try String(contentsOf: Self.views.appendingPathComponent("HomeSplitView.swift"), encoding: .utf8)
        XCTAssertTrue(home.contains("TafStateMascot(taf: taf)"))
        XCTAssertTrue(split.contains("TafStateMascot(taf: taf, size: 34)"))
        let components = try String(contentsOf: Self.views.deletingLastPathComponent().appendingPathComponent("Design/Components.swift"), encoding: .utf8)
        let row = try XCTUnwrap(components.range(of: "struct TafStateMascot: View {"))
        let body = components[row.upperBound...].prefix(600)
        XCTAssertTrue(body.contains("motion: .still"), "a list's mascot never moves")
    }
}
