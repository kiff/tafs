import XCTest
@testable import Tafs

/// Home's one entrance to Needs you (the design book's page 1): the count, then up to two waiting jobs whole, one button.
final class HomeQueueTests: XCTestCase {
    private func home() throws -> String {
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs")
        return try String(contentsOf: root.appendingPathComponent("Views/HomeView.swift"), encoding: .utf8)
    }

    func testTheQueueIsOneEntranceWithUpToTwoJobsWhole() throws {
        let src = try home()
        // Up to two, in Needs you's order, each with its taf; the whole block is one button to Needs you.
        XCTAssertTrue(src.contains("Array(model.held.compactMap { call in model.taf(call.tafID).map { (call: call, taf: $0) } }.prefix(2))"))
        XCTAssertTrue(src.contains("Button { tab = .needsYou } label: { needsYouQueue(queue) }"))
        // The count leads the block: tafs cloud's line, with the way in.
        XCTAssertTrue(src.contains("Text(model.needsYouWords).scaledFont(17, weight: .semibold).foregroundColor(Theme.amberText)"))
        // Each job's action whole: no one-line limit, never an ellipsis.
        XCTAssertTrue(src.contains("Text(waiting.call.proposed.summary).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)\n                            .fixedSize(horizontal: false, vertical: true)"))
        XCTAssertFalse(src.contains("needsYouStrip"), "the one-call strip is gone")
        // Said once: the big line drops the count while the block shows it.
        XCTAssertTrue(src.contains("if queue.isEmpty {\n                    Text(model.needsYouWords)"))
    }
}
