import XCTest

/// The owner's 845 test, pinned so it can't come back: a sent message goes to the top of the
/// chat at once and stays there while the taf thinks, works and answers; the work block sits
/// under it with the answer below, and it folds in place to "Worked for" when the run ends;
/// when the thread's stored copy then replaces the message shown, nothing moves (the 859 test).
/// The sample taf streams its answer as a real one does, so this runs with no server; it goes from
/// one part to the next only once the test has seen it (`-sampleReplyStepped`, `sample-next`), so a
/// slow simulator makes it slower, never too late to see a part.
final class ChatPinUITests: TafsUITestCase {
    @MainActor
    func testASentMessageGoesToTheTopAndTheWorkSitsUnderIt() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-screenshots", "YES", "-tab", "tafs", "-screen", "chat", "-sampleReplyStepped", "YES"]
        launch(app)

        let field = app.descendants(matching: .any)["chat-field"]
        XCTAssertTrue(field.waitForExistence(timeout: 30), "the chat's field")
        let words = "Which refunds went out this morning?"
        // The field takes the keyboard a moment after the tap on a slow simulator, and an alert
        // the monitor closes can take the tap: typing waits for the keyboard, tapping once more.
        typeInto(field, text: words)
        app.buttons["chat-send"].tap()

        let thread = app.descendants(matching: .any)["chat-thread"]
        let sent = app.staticTexts.matching(identifier: "owner-message").matching(NSPredicate(format: "label == %@", words)).firstMatch
        // On hosted runners (26 December) this failed twice of three: the field typed and Send tapped, and no message in 20 s,
        // while a run that typed later still passed. A minute, as the streaming answer below has, and a failure that says why.
        // If it still isn't there, say what the field and the thread hold: words left in the field mean Send didn't take, an empty
        // field and no message mean it went and wasn't drawn.
        // And what owner messages are drawn, with their words and where: none means the pinned row wasn't laid out where the
        // thread scrolled; one with other words means the words that went aren't the ones typed.
        func drawn() -> String {
            app.staticTexts.matching(identifier: "owner-message").allElementsBoundByIndex.map { "\"\($0.label)\" at \(Int($0.frame.minY))" }
                .joined(separator: "; ")
        }
        XCTAssertTrue(sent.waitForExistence(timeout: 60),
                      "the sent message; field: \(field.value ?? "nil"), thread: \(thread.value ?? "nil"), send enabled: \(app.buttons["chat-send"].isEnabled), owner messages drawn: [\(drawn())], thread at \(Int(thread.frame.minY))…\(Int(thread.frame.maxY))")
        /// How far the sent message is from the top of the thread.
        func fromTop() -> CGFloat { sent.frame.minY - thread.frame.minY }
        /// Where things are, and what the pin says, for a failure.
        func seen() -> String { "\(Int(fromTop())) pt down; message \(sent.frame), thread \(thread.frame); \(thread.value ?? "")" }
        let atTop: CGFloat = 90
        /// How far one thing may reach over the one it sits under and still count as under it: rounding and spacing differ
        /// by a point or two between iOS versions and devices. iOS 27.2 draws the streaming answer exactly 2 points into
        /// the work block, and 2 points of slack then misses by a floating-point hair (386.99999999999994 against 387), so 3.
        let slack: CGFloat = 3

        // At the top within a moment of Send, before any answer: never at the end of the run.
        XCTAssertTrue(within(1.0) { fromTop() < atTop }, "the sent message reached the top at once: \(seen())")

        // While the taf thinks and works: still at the top, one work block under it.
        let work = app.descendants(matching: .any)["work-block"]
        XCTAssertTrue(work.waitForExistence(timeout: 10), "the work block")
        XCTAssertLessThan(fromTop(), atTop, "it stayed at the top while the taf worked: \(seen())")
        XCTAssertGreaterThanOrEqual(work.frame.minY, sent.frame.maxY - slack, "the work block is under the message")
        let workAt = work.frame.minY
        // Seen: the sample goes on to writing.
        let next = app.buttons["sample-next"]
        XCTAssertTrue(next.waitForExistence(timeout: 10), "the sample's next step")
        next.tap()

        // While it writes: the answer streams below the work block, and nothing above moved.
        let answer = app.descendants(matching: .any)["answer-streaming"]
        XCTAssertTrue(answer.waitForExistence(timeout: 60), "the streaming answer")
        XCTAssertGreaterThanOrEqual(answer.frame.minY, work.frame.maxY - slack, "the answer streams below the work block")
        XCTAssertLessThan(fromTop(), atTop, "it stayed at the top while the answer streamed: \(seen())")
        // Seen: the sample ends its run.
        next.tap()

        // Done: the block folds in place to "Worked for", still under the message, above the answer.
        let summary = app.descendants(matching: .any)["work-summary"]
        XCTAssertTrue(summary.waitForExistence(timeout: 120), "Worked for")
        XCTAssertGreaterThanOrEqual(summary.frame.minY, sent.frame.maxY - slack, "Worked for is under the message")
        XCTAssertLessThan(abs(summary.frame.minY - workAt), 24, "it folded in place, without moving")
        XCTAssertLessThan(fromTop(), atTop, "the message is still at the top: \(seen())")

        // After the run: the thread's stored copy took the place of the message shown while it
        // worked, under another id, as tafs cloud's reload does. The chat stays where it was,
        // the message and the answer on screen, never scrolled past the end, blank (859).
        let sentAt = sent.frame.minY, summaryAt = summary.frame.minY
        RunLoop.current.run(until: Date().addingTimeInterval(4))
        let reply = app.descendants(matching: .any).matching(identifier: "taf-message").allElementsBoundByIndex.last
        XCTAssertTrue(sent.exists && thread.frame.intersects(sent.frame) && sent.isHittable, "the sent message is on screen after the run: \(seen())")
        XCTAssertLessThan(abs(sent.frame.minY - sentAt), 2, "the sent message stayed where it was: \(seen())")
        XCTAssertLessThan(abs(summary.frame.minY - summaryAt), 2, "Worked for stayed where it was")
        XCTAssertTrue(reply.map { $0.exists && thread.frame.intersects($0.frame) && $0.frame.minY >= summary.frame.maxY - slack } ?? false,
                      "the answer is on screen, under Worked for: \(seen())")

        // Back from another app: the chat shows its messages, not a blank screen (845, item 3).
        XCUIDevice.shared.press(.home)
        RunLoop.current.run(until: Date().addingTimeInterval(2))
        app.activate()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 10))
        XCTAssertTrue(within(3.0) { sent.exists && thread.frame.intersects(sent.frame) && sent.isHittable },
                      "the sent message is on screen after coming back")
        XCTAssertTrue(summary.exists && thread.frame.intersects(summary.frame), "Worked for is on screen after coming back")
    }

    /// A message that couldn't go lets the pin go, as on Android (docs/chat.md): nothing is pinned, and the
    /// chat is at its end, where the Not sent bubble and its Retry show. Pinned, Retry left the pin on a row
    /// that was gone.
    @MainActor
    func testAMessageThatCouldntGoLetsThePinGo() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-screenshots", "YES", "-tab", "tafs", "-screen", "chat", "-sampleSendFails", "YES"]
        launch(app)

        let field = app.descendants(matching: .any)["chat-field"]
        XCTAssertTrue(field.waitForExistence(timeout: 30), "the chat's field")
        typeInto(field, text: "Which refunds went out this morning?")
        app.buttons["chat-send"].tap()

        let thread = app.descendants(matching: .any)["chat-thread"]
        let retry = app.buttons["unsent.retry"]
        XCTAssertTrue(retry.waitForExistence(timeout: 5), "the Not sent bubble, with Retry")
        XCTAssertTrue(within(2.0) { (thread.value as? String)?.hasPrefix("pinned none") == true },
                      "nothing is pinned: \(thread.value ?? "")")
        XCTAssertTrue(within(2.0) { retry.isHittable && thread.frame.contains(retry.frame) }, "the chat is at its end, Retry on screen")
    }

    /// Whether `condition` holds within `seconds`, checked every tenth of a second.
    @MainActor
    private func within(_ seconds: TimeInterval, _ condition: () -> Bool) -> Bool {
        let end = Date().addingTimeInterval(seconds)
        repeat {
            if condition() { return true }
            RunLoop.current.run(until: Date().addingTimeInterval(0.1))
        } while Date() < end
        return condition()
    }
}
