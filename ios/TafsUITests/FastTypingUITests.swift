import XCTest

/// A letter typed fast in a chat stays where it was typed. From iOS 18 the field was handed back an older place for its
/// insertion point, so the letters after it went before the one just typed: "Whch refunds went out this morning?i", the chat
/// pin test on a hosted runner, at times only. So it's typed fifty times in one run, each sentence read back from the field
/// before the next. A taf's chat and Coach's both type into `ChatField`, the box this types into (`ChatTests` pins that
/// Coach's is the same).
final class FastTypingUITests: TafsUITestCase {
    @MainActor
    func testFiftySentencesTypedFastKeepEveryLetterInPlace() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-screenshots", "YES", "-tab", "tafs", "-screen", "chat"]
        launch(app)
        let field = app.descendants(matching: .any)["chat-field"]
        XCTAssertTrue(field.waitForExistence(timeout: 30), "the chat's field")
        let sentences = ["Which refunds went out this morning?", "List every invoice from last week, please.",
                         "Tell me when a new order comes in.", "Answer each support mail before noon.",
                         "What did the shop sell yesterday?"]
        typeInto(field, text: sentences[0])
        var wrong: [String] = []
        for round in 0..<50 {
            let typed = sentences[round % sentences.count]
            if round > 0 { field.typeText(typed) }
            let got = field.value as? String ?? ""
            if got != typed { wrong.append("\(round): \"\(got)\"") }
            // Emptied for the next one, by the keyboard as a person does.
            field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: max(got.count, typed.count) + 2))
        }
        XCTAssertTrue(wrong.isEmpty, "letters out of place in \(wrong.count) of 50: \(wrong.prefix(5).joined(separator: "; "))")
    }
}
