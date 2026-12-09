import XCTest
@testable import Tafs

/// A taf's row in the tafs list draws the mascot's still for its state (design/voice-f-mockup, "Home, ten tafs"): Working
/// while it runs, Needs you while it waits, else Idle, never moving; every other screen keeps the coloured initial.
final class TafRowMascotTests: XCTestCase {
    private static let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        .deletingLastPathComponent()

    private func taf(_ state: TafState) -> Taf {
        var t = Taf(name: "Refunds", job: "", tools: [], colorIndex: 0, card: Card(rules: [], issuedBy: "You"))
        t.state = state
        return t
    }

    func testEachStateDrawsItsStill() {
        XCTAssertEqual(TafRowMascot.face(taf(.working)), .working)
        XCTAssertEqual(TafRowMascot.face(taf(.waiting)), .needsYou)
        for state in [TafState.idle, .paused, .revoked, .halted] {
            XCTAssertEqual(TafRowMascot.face(taf(state)), .idle, state.rawValue)
        }
    }

    /// The face is Talk's, so the list and the Talk button never disagree about a taf.
    func testTheRowsFaceIsTalksFace() {
        for state in [TafState.working, .waiting, .idle, .paused, .revoked, .halted] {
            XCTAssertEqual(TafRowMascot.face(taf(state)), TalkButton.face(state), state.rawValue)
        }
    }

    /// Only the tafs list's two rows draw it, still; the other screens keep the initial.
    func testOnlyTheListsRowsDrawItAndNothingMoves() throws {
        func source(_ path: String) throws -> String { try String(contentsOf: Self.repo.appendingPathComponent(path), encoding: .utf8) }
        let home = try source("ios/Tafs/Views/HomeView.swift")
        let start = try XCTUnwrap(home.range(of: "struct TafRow: View {"))
        XCTAssertTrue(home[start.upperBound...].prefix(900).contains("TafRowMascot(taf: taf)"), "the iPhone's Your tafs row")
        let split = try source("ios/Tafs/Views/HomeSplitView.swift")
        XCTAssertTrue(split.contains("TafRowMascot(taf: taf, size: 34)"), "the iPad's sidebar row")
        let components = try source("ios/Tafs/Design/Components.swift")
        let view = try XCTUnwrap(components.range(of: "struct TafRowMascot: View {"))
        // The view's own lines, up to its closing brace: a fixed window would read the next view's modifiers.
        let rest = components[view.upperBound...]
        let body = String(rest[..<(rest.range(of: "\n}\n")?.lowerBound ?? rest.endIndex)])
        XCTAssertTrue(body.contains("motion: .still"), "nothing in the list moves")
        // Bare, as the validated frame: the still alone, no tile or line; the doors' served rim stays.
        for decoration in [".background(", ".clipShape(", ".stroke("] {
            XCTAssertFalse(body.contains(decoration), "the row's still is bare: no \(decoration)")
        }
        XCTAssertTrue(body.contains("DoorRim(rim: taf.avatarRim"), "an open door still lights the row's rim")
        for other in ["ios/Tafs/Views/NeedsYouView.swift", "ios/Tafs/Views/TafDetailView.swift", "ios/Tafs/Views/BriefView.swift"] {
            XCTAssertFalse(try source(other).contains("TafRowMascot"), "\(other) keeps the initial")
        }
    }
}
