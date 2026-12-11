import XCTest

/// Talk floats over the chat's foot (`design/voice-f-mockup`, "After the call"): at the chat's newest, as it opens, the
/// last message and its time end above Talk, never under it. Only scrolled up does text pass under Talk. The sample's
/// chat with a call's turns stands in for a taf's. Nothing is read or sent.
final class TalkRoomUITests: TafsUITestCase {
    @MainActor
    func testAtTheNewestTheLastMessageEndsAboveTalk() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-screenshots", "YES", "-tab", "tafs", "-screen", "chat", "-voice", "YES", "-turns", "YES"]
        launch(app)

        let talk = app.descendants(matching: .any)["voice-talk"]
        XCTAssertTrue(talk.waitForExistence(timeout: 30), "Talk drawn over the chat")
        let thread = app.descendants(matching: .any)["chat-thread"]
        XCTAssertTrue(thread.waitForExistence(timeout: 10), "the chat")
        // The chat settles at its newest; until it does, a line may still be passing under Talk.
        func under() -> [String] {
            thread.staticTexts.allElementsBoundByIndex
                .filter { $0.exists && !$0.frame.isEmpty && $0.frame.intersects(talk.frame) }
                .map(\.label)
        }
        var covered = under()
        let until = Date().addingTimeInterval(10)
        while !covered.isEmpty, Date() < until {
            RunLoop.current.run(until: Date().addingTimeInterval(0.5))
            covered = under()
        }
        XCTAssertEqual(covered, [], "nothing in the chat ends under Talk at its newest")
        let last = thread.staticTexts.allElementsBoundByIndex.filter { $0.exists && !$0.frame.isEmpty }.max { $0.frame.maxY < $1.frame.maxY }
        XCTAssertNotNil(last, "the chat has its messages")
        if let last { XCTAssertLessThanOrEqual(last.frame.maxY, talk.frame.minY, "the last line, \(last.label), ends above Talk") }
    }
}
