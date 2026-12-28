import XCTest

/// A letter typed fast in a chat stays where it was typed. Each time it went wrong on a hosted runner it was right after the chat
/// opened, with the app still reading and drawing ("Whch refunds went out this morning?i", the chat pin test): a sentence typed
/// into a chat where nothing moves meets nothing (fifty of fifty, on code that has the fault). So these type while the chat is
/// redrawn: under an answer that comes in word by word, as a person types their next line while a taf answers; and the moment
/// a chat opens, anew each time. A taf's chat and Coach's type into the same `ChatField` (`ChatTests` pins that).
final class FastTypingUITests: TafsUITestCase {
    private let sentences = ["Which refunds went out this morning?", "List every invoice from last week, please.",
                             "Tell me when a new order comes in.", "Answer each support mail before noon.",
                             "What did the shop sell yesterday?"]

    /// The field's words once they've stopped changing, and the box emptied for the next one, by the keyboard as a person does.
    /// Read as soon as the typing call returned, a slower machine had its last keys still on their way: in run 52198211950 the
    /// box held "…this morn" at 24.25 s and the whole sentence, each letter in its place, from 24.60 s. So it's read until it
    /// stays the same three times in a row, a fifth of a second apart, for five seconds at most. A letter in the wrong place
    /// stays wrong, so it still fails.
    private func readAndEmpty(_ field: XCUIElement, typed: String) -> String {
        let got = settled(field)
        field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: max(got.count, typed.count) + 2))
        return got
    }

    /// What the field holds once it has read the same three times in a row, a fifth of a second apart; five seconds at most.
    private func settled(_ field: XCUIElement) -> String {
        var last = field.value as? String ?? ""
        var same = 0
        let end = Date().addingTimeInterval(5)
        while same < 3, Date() < end {
            Thread.sleep(forTimeInterval: 0.2)
            let now = field.value as? String ?? ""
            if now == last { same += 1 } else { same = 0; last = now }
        }
        return last
    }

    /// Ten sentences, each typed right after the one before is sent, while the sample's answer to it thinks, works and
    /// comes in word by word (slowed, so the chat is redrawn the whole time the keys go). The long run went to fifty: at
    /// c48b63e4c, 45 of them came right before the job's 45 minutes ran out, the test's own looking through a chat that
    /// grows taking each round from 11 seconds to 60.
    @MainActor
    func testTenSentencesTypedWhileAnAnswerComesInKeepEveryLetterInPlace() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-screenshots", "YES", "-tab", "tafs", "-screen", "chat", "-sampleReplySeconds", "3"]
        launch(app)
        let field = app.descendants(matching: .any)["chat-field"]
        XCTAssertTrue(field.waitForExistence(timeout: 30), "the chat's field")
        typeInto(field, text: "Hello")
        app.buttons["chat-send"].tap()
        var wrong: [String] = []
        for round in 0..<10 {
            let typed = sentences[round % sentences.count]
            // Send puts the keyboard down: the box is tapped again, as a person does, and typed into at once.
            typeInto(field, text: typed)
            let got = readAndEmpty(field, typed: typed)
            if got != typed { wrong.append("\(round): \"\(got)\"") }
            // The next answer begins: a short line sent, so the chat is redrawn under the next sentence too.
            field.typeText("Go on")
            if app.buttons["chat-send"].waitForExistence(timeout: 5), app.buttons["chat-send"].isHittable { app.buttons["chat-send"].tap() }
            // Send can stand while the answer runs and send nothing: what's left is emptied, so the next sentence starts in an
            // empty box. A tap into a box that holds text puts the cursor where iOS puts it, on main's code as with the mend
            // (run 52062966670: 9 of 10 typed before what was there), so the box is tapped at its end, and the line deleted.
            let left = field.value as? String ?? ""
            if !left.isEmpty, left != field.placeholderValue {
                field.coordinate(withNormalizedOffset: CGVector(dx: 0.98, dy: 0.5)).tap()
                field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: left.count + 2))
            }
        }
        XCTAssertTrue(wrong.isEmpty, "letters out of place in \(wrong.count) of 10: \(wrong.prefix(5).joined(separator: "; "))")
    }

    /// Five times, the chat opened anew and a sentence typed at once, while it's still being read and drawn. The long run
    /// opened it twenty times: 3 of 20 went wrong on main's code (34734d520), and 20 of 20 came right with the mend, at
    /// 97617b339 and again at c48b63e4c.
    @MainActor
    func testASentenceTypedAsTheChatOpensKeepsEveryLetterInPlace() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-screenshots", "YES", "-tab", "tafs", "-screen", "chat"]
        launch(app)
        let field = app.descendants(matching: .any)["chat-field"]
        var wrong: [String] = []
        for round in 0..<5 {
            if round > 0 { app.terminate(); app.launch() }
            XCTAssertTrue(field.waitForExistence(timeout: 30), "the chat's field, opening \(round)")
            let typed = sentences[round % sentences.count]
            typeInto(field, text: typed)
            let got = readAndEmpty(field, typed: typed)
            if got != typed { wrong.append("\(round): \"\(got)\"") }
        }
        XCTAssertTrue(wrong.isEmpty, "letters out of place in \(wrong.count) of 5: \(wrong.prefix(5).joined(separator: "; "))")
    }
}
