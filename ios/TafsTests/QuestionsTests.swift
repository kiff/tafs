import XCTest
@testable import Tafs

/// Several questions at once (kiff/tafs#138, item 57): the card is the agent's, its answers
/// one message, read back in the owner's words.
@MainActor
final class QuestionsTests: XCTestCase {
    static let card = #"""
    {"type":"questions","id":"setup-basics","text":"Three things before I connect Stripe:",
     "questions":[
       {"id":"mode","text":"Test mode or real money?","options":[{"value":"test","label":"Test mode","description":"Recommended to start"},{"value":"live","label":"Real money"}]},
       {"id":"tools","text":"What may it do?","multi":true,"options":[{"value":"refund","label":"Refund"},{"value":"read","label":"Look up payments"}]},
       {"id":"limit","text":"How much a day before it asks you?","note":"Each refund over 50 € already waits for you.","options":[{"value":"10000","label":"100 €"},{"value":"25000","label":"250 €"}]}]}
    """#

    func testTheCardIsTheAgents() throws {
        let c = try JSONDecoder().decode(SetupComponent.self, from: Data(Self.card.utf8))
        XCTAssertEqual(c.type, .questions)
        XCTAssertEqual(c.questions?.map(\.id), ["mode", "tools", "limit"])
        XCTAssertEqual(c.questions?.first?.options.first?.description, "Recommended to start")
        XCTAssertEqual(c.questions?[1].multi, true)
        XCTAssertEqual(c.questions?[2].note, "Each refund over 50 € already waits for you.")
        XCTAssertNil(try JSONDecoder().decode(SetupComponent.self, from: Data(#"{"type":"confirm","id":"c1","text":"Ok?","options":[]}"#.utf8)).questions)
    }

    func testTheAnswersAreOneMessageReadBackInTheOwnersWords() throws {
        let c = try JSONDecoder().decode(SetupComponent.self, from: Data(Self.card.utf8))
        let text = QuestionAnswers.encode(["mode": .choice("test"), "tools": .choices(["refund", "read"]), "limit": .own("300 € on weekdays")])
        XCTAssertEqual(text, #"{"limit":{"own":"300 € on weekdays"},"mode":{"value":"test"},"tools":{"values":["refund","read"]}}"#)
        XCTAssertEqual(QuestionAnswers.decode(text)?["limit"], .own("300 € on weekdays"))
        XCTAssertEqual(QuestionAnswers.words(text, questions: c.questions ?? []),
                       "Test mode · Refund, Look up payments · In your words: “300 € on weekdays”", "in the card's order")
        XCTAssertNil(QuestionAnswers.words("not json", questions: c.questions ?? []))

        let answer = try XCTUnwrap(SetupThread.Answer("[questions setup-basics] " + text))
        XCTAssertEqual(answer.type, "questions")
        XCTAssertEqual(answer.id, "setup-basics")
        XCTAssertEqual(answer.text, text)
    }

    /// A multi question's answer is its picks or the owner's words, never words that
    /// silently drop the picks on screen.
    func testAMultiQuestionIsItsPicksOrTheOwnersWords() throws {
        let c = try JSONDecoder().decode(SetupComponent.self, from: Data(Self.card.utf8))
        let tools = try XCTUnwrap(c.questions?.first { $0.multi == true })
        let (first, second) = (tools.options[0].value, tools.options[1].value)
        var s = QuestionSelection()
        s.pick(tools, first)
        s.pick(tools, second)
        XCTAssertEqual(s.answer(tools), .choices([first, second]))

        s.toggleOwn(tools)
        XCTAssertEqual(s.picked[tools.id], [], "opening Something else… clears the picks")
        XCTAssertNil(s.answer(tools), "no words yet: no answer")
        s.own[tools.id] = "only refunds under 50 €"
        XCTAssertEqual(s.answer(tools), .own("only refunds under 50 €"))

        s.pick(tools, first)
        XCTAssertFalse(s.ownOpen.contains(tools.id), "picking a choice closes the own field")
        XCTAssertEqual(s.answer(tools), .choices([first]))
    }

    /// A question with no choice is what only its person can type (an address), as Android and Windows: its box stands open
    /// with nothing to press first, whether `options` comes empty, null or not at all; a blank box is no answer.
    func testAQuestionWithNoChoiceStandsOpenToTypeIn() throws {
        for options in [#","options":[]"#, #","options":null"#, ""] {
            let json = #"{"type":"questions","id":"q2","questions":[{"id":"address","text":"Where should the pens be delivered?"\#(options)}]}"#
            let c = try JSONDecoder().decode(SetupComponent.self, from: Data(json.utf8))
            let address = try XCTUnwrap(c.questions?.first, options)
            XCTAssertEqual(address.options, [], options)
            var s = QuestionSelection()
            XCTAssertTrue(s.writes(address), "its box stands with nothing pressed")
            XCTAssertNil(s.answer(address), "an empty box is no answer")
            s.own[address.id] = "   "
            XCTAssertNil(s.answer(address), "a blank one either")
            s.own[address.id] = "  1 Rue de Test, 75001 Paris  "
            XCTAssertEqual(s.answer(address), .own("1 Rue de Test, 75001 Paris"))
        }
        let mode = try XCTUnwrap(JSONDecoder().decode(SetupComponent.self, from: Data(Self.card.utf8)).questions?.first)
        XCTAssertFalse(QuestionSelection().writes(mode), "a question with choices waits for Something else…")
        XCTAssertThrowsError(try JSONDecoder().decode(SetupComponent.Question.self, from: Data(#"{"id":"a","text":"b","options":"c"}"#.utf8)),
                             "choices of another shape still fail")
        let view = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/Views/QuestionsCard.swift"), encoding: .utf8)
        XCTAssertTrue(view.contains("if !q.options.isEmpty {"), "no choice row, and no Something else…, where there's no choice")
        XCTAssertTrue(view.contains("if selection.writes(q) {"), "the box stands")
    }
}

/// KIFF hears the phone's languages, so its own words reach the owner in theirs (kiff/tafs#75).
@MainActor
final class AcceptLanguageTests: XCTestCase {
    func testThePhonesLanguagesInOrderWithEnglishLast() {
        XCTAssertEqual(KIFFClient.acceptLanguage(["es-CO", "fr-FR"]), "es-CO, fr-FR;q=0.9, en;q=0.8")
        XCTAssertEqual(KIFFClient.acceptLanguage(["en-US"]), "en-US")
        XCTAssertEqual(KIFFClient.acceptLanguage([]), "en")
    }

    /// The servers hear the languages the screens are in: the one they resolved to first, then the
    /// phone's others the app ships, by the app's own code, at most four, English last.
    func testTheServersHearTheScreensLanguages() {
        let all = ["en", "de", "fr", "es", "it", "pt", "nl", "pl", "ko", "ja", "et", "lt", "lv", "cs", "sk", "sl", "hu", "ro", "bg", "hr", "tr", "id", "vi", "th", "zh-Hant", "ar", "sr-Latn", "sq", "ka", "hy", "az", "bn", "he", "ca", "mk", "mn", "ne", "km", "lo", "tk", "hi", "ur"]
        XCTAssertEqual(KIFFClient.screenLanguages(resolved: "de", preferred: ["de-CH", "fr-FR", "sw-KE"], shipped: all), ["de", "fr"])
        XCTAssertEqual(KIFFClient.acceptLanguage(KIFFClient.screenLanguages(resolved: "pt", preferred: ["pt-BR", "en-US"], shipped: all)), "pt, en;q=0.9")
        // A phone in a language the app doesn't ship gets the screens' language, then English.
        XCTAssertEqual(KIFFClient.screenLanguages(resolved: "en", preferred: ["sw-KE"], shipped: all), ["en"])
        XCTAssertEqual(KIFFClient.screenLanguages(resolved: "nl", preferred: ["sw-KE", "nl-BE", "pl-PL", "it-IT", "es-ES", "fr-FR"], shipped: all), ["nl", "pl", "it", "es"])
        // A language only Siri's phrases are in never counts.
        XCTAssertEqual(KIFFClient.screenLanguages(resolved: "es", preferred: ["es-ES"], shipped: ["en"]), ["en"])
        // The app ships what languages.json ships: its languages, then each regional variant (pt-BR).
        XCTAssertEqual(Words.languages, all + ["pt-BR"])
        // Traditional Chinese ships as "zh-Hant" and the servers hear it as "zh" (kiff.dev serves it under /zh/), by script or by
        // a region that writes it; Simplified Chinese isn't shipped, so it is not mistaken for it.
        XCTAssertEqual(KIFFClient.screenLanguages(resolved: "zh-Hant", preferred: ["zh-Hant-TW"], shipped: Words.languages), ["zh"])
        XCTAssertEqual(KIFFClient.screenLanguages(resolved: "en", preferred: ["zh-TW", "en-US"], shipped: Words.languages), ["en", "zh"])
        XCTAssertEqual(KIFFClient.screenLanguages(resolved: "en", preferred: ["zh-Hans-CN"], shipped: Words.languages), ["en"])
        // Serbian ships in Latin script ("sr-Latn") and the servers hear it as "sr" (kiff.dev serves it under /sr/), by its script;
        // a Cyrillic tag isn't the language the app ships.
        XCTAssertEqual(KIFFClient.screenLanguages(resolved: "sr-Latn", preferred: ["sr-Latn-RS"], shipped: Words.languages), ["sr"])
        XCTAssertEqual(KIFFClient.screenLanguages(resolved: "en", preferred: ["sr-Cyrl-RS", "sr-RS"], shipped: Words.languages), ["en"])
        XCTAssertEqual(KIFFClient.acceptLanguage(KIFFClient.withVariant("zh-Hant", ["zh"], shipped: Words.languages)), "zh-Hant, zh;q=0.9, en;q=0.8")
        // A variant's screens are its language's to the servers: a phone in Brazil sends pt.
        XCTAssertEqual(KIFFClient.screenLanguages(resolved: "pt-BR", preferred: ["pt-BR"], shipped: Words.languages), ["pt"])
        // Accept-Language names the variant first, then its language, as Android sends it.
        XCTAssertEqual(KIFFClient.acceptLanguage(KIFFClient.withVariant("pt-BR", ["pt"], shipped: Words.languages)), "pt-BR, pt;q=0.9, en;q=0.8")
        XCTAssertEqual(KIFFClient.withVariant("pt", ["pt"], shipped: Words.languages), ["pt"], "no variant: unchanged")
        XCTAssertEqual(KIFFClient.withVariant("pt-BR", ["de", "pt"], shipped: Words.languages), ["de", "pt"], "only before its own language")
        XCTAssertEqual(KIFFClient.withVariant("es-MX", ["es"], shipped: Words.languages), ["es"], "a variant the app doesn't ship: unchanged")
    }
}
