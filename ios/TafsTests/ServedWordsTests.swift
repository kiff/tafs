import XCTest
@testable import Tafs

/// tafs cloud's served words on iPhone and iPad (docs/ios-app.md, Served words): the shared rule, read as served.py reads it;
/// the overlay that turns a pack into the catalog's lines; and the store that keeps a pack and asks for a newer one.
final class ServedWordsTests: XCTestCase {
    private static let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()

    private func json(_ path: String) throws -> [String: Any] {
        try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: Self.repo.appendingPathComponent(path))) as? [String: Any])
    }

    /// Every case of the shared vectors reads as served.py reads it, so the phone takes exactly the lines the other apps take.
    func testEveryCaseOfTheSharedVectorsReadsAsServedPyReadsIt() throws {
        let cases = try XCTUnwrap(json("vectors/served-words.json")["cases"] as? [[String: Any]])
        XCTAssertGreaterThanOrEqual(cases.count, 40)
        for c in cases {
            var built: ServedWords.Line?
            if let s = c["built"] as? String { built = .plain(s) } else if let d = c["built"] as? [String: String] { built = .count(d) }
            let served: Any? = c["served"] is NSNull ? nil : c["served"]
            XCTAssertEqual(ServedWords.usable(built: built, served: served, held: (c["held"] as? Bool) ?? false), c["use"] as? Bool,
                           "\(c["name"] ?? "?")")
        }
    }

    /// The build's table (`words_values.json`): app/strings/generate.py writes it, and the app ships it in its bundle.
    private func build() throws -> ServedOverlay.Build {
        try XCTUnwrap(ServedOverlay.Build.parse(Data(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/words_values.json"))))
    }

    /// Each language's catalog entry for a key, as the app reads it.
    private func catalog(_ lang: String) throws -> [String: String] {
        let strings = try XCTUnwrap(json("ios/Tafs/Localizable.xcstrings")["strings"] as? [String: [String: Any]])
        return strings.compactMapValues { entry in
            ((entry["localizations"] as? [String: Any])?[lang] as? [String: Any])
                .flatMap { ($0["stringUnit"] as? [String: Any])?["value"] as? String }
        }
    }

    /// app/strings' own lines for a language: every file in its folder, by key.
    private func written(_ lang: String) throws -> [String: Any] {
        let folder = Self.repo.appendingPathComponent("app/strings/\(lang)")
        var lines: [String: Any] = [:]
        for file in try FileManager.default.contentsOfDirectory(atPath: folder.path) where file.hasSuffix(".json") {
            for (key, line) in try json("app/strings/\(lang)/\(file)") { lines[key] = line }
        }
        return lines
    }

    /// Every shipped language's plain lines read back from the catalog exactly as app/strings writes them, and written back to
    /// the catalog exactly: so the build's own line is what a served one is checked against, and a served one lands as the
    /// catalog would hold it (a name at its place, `%` doubled only in a line with values).
    func testEveryShippedLanguagesLinesReadBackAsWrittenAndWriteBackAsTheCatalogHoldsThem() throws {
        let build = try build()
        let shipped = try XCTUnwrap(json("app/strings/languages.json")["shipped"] as? [String])
        var checked = 0
        for lang in shipped {
            let entries = try catalog(lang)
            for (key, line) in try written(lang) where build.plain.contains(key) {
                guard let text = line as? String, let entry = entries[key] else { continue }
                checked += 1
                XCTAssertEqual(ServedOverlay.asWritten(entry, values: build.values[key]), text, "\(lang) \(key)")
                XCTAssertEqual(ServedOverlay.asEntry(text, values: build.values[key]), entry, "\(lang) \(key)")
            }
        }
        XCTAssertGreaterThan(checked, 10_000)
    }

    private func pack(_ lines: [String: Any], lang: String = "fr") -> ServedOverlay.Pack {
        ServedOverlay.Pack(lang: lang, version: "v1", lines: lines)
    }

    /// A served line stands only where the build's own allows it: a reworded plain line, its values at their places, a `%`
    /// doubled where the line has values; never one that drops or adds a value, adds a link, is held, isn't a plain line, or
    /// has a count's shape. One the pack writes as the build does lays nothing.
    func testAServedLineStandsOnlyWhereTheBuildsOwnLineAllowsIt() throws {
        let build = try build()
        let fr = try catalog("fr")
        let built: (String) -> String = { fr[$0] ?? $0 }
        // A held key that's also a plain line: only the held check keeps it, so dropping that check fails this test.
        XCTAssertTrue(build.held.contains("needs_you.approve_once"))
        XCTAssertTrue(build.plain.contains("needs_you.approve_once"))
        XCTAssertNotEqual(built("needs_you.approve_once"), "Approuver une seule fois", "a reworded line usable would take")
        XCTAssertFalse(build.plain.contains("_language"))
        XCTAssertEqual(build.values["alert.blocked.body"], ["device", "device|This"])
        let lines = ServedOverlay.lines(pack([
            "account.voice.title": "Voix !",
            "alert.taf_needs_you": "{taf} a besoin de vous, 100 %",
            "alert.blocked.body": "{device|This} ne demande plus : activez les alertes de tafs dans Réglages.",
            "alert.not_on": "Pas d'alertes.",
            "alert.needs_you": "Voir https://example.com",
            "alert.haptics": ["one": "x", "other": "y"],
            "needs_you.approve_once": "Approuver une seule fois",
            "_language": "en",
            "account.voice.switch": try XCTUnwrap(ServedOverlay.asWritten(built("account.voice.switch"), values: nil)),
        ]), build: build, built: built)
        XCTAssertEqual(lines, [
            "account.voice.title": "Voix !",
            "alert.taf_needs_you": "%1$@ a besoin de vous, 100 %%",
            "alert.blocked.body": "%2$@ ne demande plus : activez les alertes de tafs dans Réglages.",
        ])
    }

    /// A pack is read only when it is one for the language asked: its language, a version and lines.
    func testAPackIsReadOnlyForTheLanguageAskedWithAVersionAndLines() {
        let good = Data(#"{"lang":"fr","version":"abc","lines":{"common.try_again":"Réessayer"}}"#.utf8)
        XCTAssertEqual(ServedOverlay.Pack.parse(good, lang: "fr")?.version, "abc")
        XCTAssertNil(ServedOverlay.Pack.parse(good, lang: "de"), "another language's pack")
        XCTAssertNil(ServedOverlay.Pack.parse(Data(#"{"lang":"fr","version":"","lines":{}}"#.utf8), lang: "fr"), "no version")
        XCTAssertNil(ServedOverlay.Pack.parse(Data(#"{"lang":"fr","version":"abc"}"#.utf8), lang: "fr"), "no lines")
        XCTAssertNil(ServedOverlay.Pack.parse(Data("not json".utf8), lang: "fr"))
    }

    /// The lines laid over the catalog's are read only while the catalog's language is theirs, and a served line fills its
    /// values as the catalog's does.
    func testServedLinesAreReadOnlyInTheirOwnLanguage() {
        let before = Words.served
        defer { Words.served = before }
        let lang = Words.built("_language")
        Words.served = (lang, ["account.voice.title": "Served title", "alert.taf_needs_you": "%1$@ — served"])
        XCTAssertEqual(Words.Account.Voice.title, "Served title")
        XCTAssertTrue(Words.Alert.tafNeedsYou(taf: "Refunds").contains("Refunds"))
        XCTAssertTrue(Words.Alert.tafNeedsYou(taf: "Refunds").hasSuffix("— served"))
        Words.served = (lang == "en" ? "fr" : "en", ["account.voice.title": "Served title"])
        XCTAssertEqual(Words.Account.Voice.title, Words.built("account.voice.title"), "another language's lines aren't read")
    }

    /// The store: a kept pack is shown, the same pack isn't checked again, the ask sends the kept pack's ETag and keeps a new
    /// pack only for the next time, a failure keeps what's kept, and the app asks at most once an hour.
    @MainActor
    func testTheStoreShowsWhatItKeepsAsksAtMostHourlyAndKeepsANewPackForNextTime() async throws {
        let before = Words.served
        defer { Words.served = before }
        let lang = Words.built("_language")
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let defaults = try XCTUnwrap(UserDefaults(suiteName: UUID().uuidString))
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [WordsServer.self]
        let table = try build()
        let store = ServedWordsStore(folder: folder, defaults: defaults, baseURL: URL(string: "https://cloud.example")!,
                                     session: URLSession(configuration: config), build: table, on: true)

        // Nothing kept: the build's lines.
        store.show()
        XCTAssertTrue(Words.served.lines.isEmpty)

        // The first ask has no ETag; its pack is kept, not shown under the screen.
        WordsServer.reply = (200, #"{"lang":"\#(lang)","version":"v1","lines":{"account.voice.title":"Served title"}}"#)
        await store.ask(lang)
        XCTAssertNil(WordsServer.asked.last?.value(forHTTPHeaderField: "If-None-Match"))
        XCTAssertEqual(WordsServer.asked.last?.url?.query, "lang=\(lang)")
        XCTAssertEqual(WordsServer.asked.last?.value(forHTTPHeaderField: "X-Tafs-App"), TafsCloud.app(), "the app and its build, as every request")
        XCTAssertNotNil(WordsServer.asked.last?.value(forHTTPHeaderField: "X-Time-Zone"))
        XCTAssertNil(WordsServer.asked.last?.value(forHTTPHeaderField: "Authorization"), "no session")
        XCTAssertTrue(Words.served.lines.isEmpty, "a new pack isn't shown under the screen on show")
        store.show()
        XCTAssertEqual(Words.served.lines["account.voice.title"], "Served title")

        // The next ask sends the kept pack's ETag; a 304, a refusal or a pack for another language keep it.
        for reply in [(304, ""), (503, "{}"), (200, #"{"lang":"xx","version":"v2","lines":{}}"#), (200, "not json")] {
            WordsServer.reply = reply
            await store.ask(lang)
            XCTAssertEqual(WordsServer.asked.last?.value(forHTTPHeaderField: "If-None-Match"), "\"v1\"")
            XCTAssertEqual(store.kept(lang)?.version, "v1", "\(reply.0)")
        }

        // At most once an hour: an open within the hour asks nothing.
        let now = Date()
        let count = WordsServer.asked.count
        store.opened(now: now)
        try await Task.sleep(nanoseconds: 300_000_000)
        XCTAssertEqual(WordsServer.asked.count, count + 1)
        store.opened(now: now.addingTimeInterval(1800))
        try await Task.sleep(nanoseconds: 300_000_000)
        XCTAssertEqual(WordsServer.asked.count, count + 1, "within the hour")
        store.opened(now: now.addingTimeInterval(3601))
        try await Task.sleep(nanoseconds: 300_000_000)
        XCTAssertEqual(WordsServer.asked.count, count + 2)
    }

    /// Off in a screenshots or UI test run: the build's lines, and nothing asked.
    @MainActor
    func testTheStoreIsOffInAScreenshotsRun() throws {
        let before = Words.served
        defer { Words.served = before }
        Words.served = ("", [:])
        let defaults = try XCTUnwrap(UserDefaults(suiteName: UUID().uuidString))
        let table = try build()
        let store = ServedWordsStore(folder: FileManager.default.temporaryDirectory, defaults: defaults, build: table, on: false)
        let count = WordsServer.asked.count
        store.opened()
        XCTAssertTrue(Words.served.lines.isEmpty)
        XCTAssertEqual(WordsServer.asked.count, count)
    }
}

/// tafs cloud's words route, stood in for: it answers `reply` and keeps each request.
private final class WordsServer: URLProtocol {
    nonisolated(unsafe) static var reply: (Int, String) = (200, "{}")
    nonisolated(unsafe) static var asked: [URLRequest] = []

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        Self.asked.append(request)
        let response = HTTPURLResponse(url: request.url!, statusCode: Self.reply.0, httpVersion: nil, headerFields: ["content-type": "application/json"])!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(Self.reply.1.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}
