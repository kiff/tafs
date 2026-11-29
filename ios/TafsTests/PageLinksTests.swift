import XCTest
@testable import Tafs

/// Links in an answer (`PageLinks`, `PageLinkGuard`): one that isn't a clean https address won't open in any answer; a clean
/// one asks first from a page turn (`page_turn`) or in Coach's answer still arriving. The flag as tafs cloud sends it, on the
/// thread's messages and on the stream, and the address as each question shows it.
@MainActor
final class PageLinksTests: XCTestCase {
    private let suite = "PageLinksTests"

    override func tearDown() {
        UserDefaults().removePersistentDomain(forName: suite)
        Words.bundle = .main
        super.tearDown()
    }

    private func message(_ json: String) throws -> TafsCloud.ChatMessage {
        try KIFFClient.decoder.decode(TafsCloud.ChatMessage.self, from: Data(json.utf8))
    }

    /// Only `page_turn: true` on a taf's message asks first. None, anything else, and the owner's own words don't.
    func testOnlyATafsMessageMarkedPageTurnAsksFirst() throws {
        let base = #""at":"2026-11-24T08:00:00Z","text":"See [the page](https://shop.example/a?b=1)","session":"s1""#
        XCTAssertTrue(try message("{\(base),\"from\":\"taf\",\"page_turn\":true}").pageTurn)
        XCTAssertFalse(try message("{\(base),\"from\":\"taf\"}").pageTurn)
        XCTAssertFalse(try message("{\(base),\"from\":\"taf\",\"page_turn\":false}").pageTurn)
        XCTAssertFalse(try message("{\(base),\"from\":\"taf\",\"page_turn\":\"yes\"}").pageTurn, "not a flag: a plain message, still read")
        XCTAssertFalse(try message("{\(base),\"from\":\"owner\",\"page_turn\":true}").pageTurn, "never on the owner's own words")
        XCTAssertFalse(TafsCloud.ChatMessage(at: Date(), from: .owner, text: "x", session: "s1", pageTurn: true).pageTurn)
        XCTAssertTrue(TafsCloud.ChatMessage(at: Date(), from: .taf, text: "x", session: "s1", pageTurn: true).pageTurn)
    }

    /// The stream's `session` event says it too, for an answer still arriving; an older tafs cloud's says nothing.
    func testTheStreamsSessionEventCarriesPageTurn() {
        func e(_ json: String) -> TafsCloud.StreamEvent? { TafsCloud.streamEvent("session", data: Data(json.utf8)) }
        XCTAssertEqual(e(#"{"session":"s1","new_session":false,"run":"r2","page_turn":true}"#),
                       .session("s1", newSession: false, run: "r2", pageTurn: true))
        XCTAssertEqual(e(#"{"session":"s1","new_session":false,"run":"r2"}"#), .session("s1", newSession: false, run: "r2"))
        XCTAssertEqual(e(#"{"session":"s1","new_session":false,"page_turn":1}"#), .session("s1", newSession: false))
    }

    /// The confirm's address: whole, as the link has it, inside a left-to-right isolate.
    func testTheAddressIsShownWholeAndLeftToRight() throws {
        let url = try XCTUnwrap(URL(string: "https://shop.example/very/long/path?token=abc&next=%2Fpay#frag"))
        let shown = PageLinks.shown(url)
        XCTAssertEqual(shown, "\u{2066}https://shop.example/very/long/path?token=abc&next=%2Fpay#frag\u{2069}")
        XCTAssertTrue(PageLinks.confirmBody(url).contains(shown), "the line holds the address in its isolate")
    }

    /// In a right-to-left language the address keeps its order: the confirm's line holds it whole, inside its isolate, so the
    /// address read is the one that opens.
    func testInArabicTheAddressKeepsItsOrder() throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        AppLanguage.choose("ar", defaults: defaults)
        let url = try XCTUnwrap(URL(string: "https://shop.example/a/b-2?id=42&q=x.y"))
        let line = PageLinks.confirmBody(url)
        XCTAssertNotEqual(line, "It came from a page Coach read. It goes to: \(PageLinks.shown(url))", "the Arabic line")
        XCTAssertTrue(line.contains("\u{2066}https://shop.example/a/b-2?id=42&q=x.y\u{2069}"))
    }

    /// Open is offered for an https address alone: another app's deep link, a phone number or plain http gets Cancel only.
    func testOnlyAnHttpsAddressCanBeOpened() throws {
        // A search address writes its words with escaped spaces, in the path or the query: those open.
        for ok in ["https://shop.example/a", "HTTPS://shop.example", "https://shop.example/a%20b",
                   "https://www.otto.de/suche/55%20zoll%20fernseher/", "https://shop.example/s?q=55%20zoll"] {
            XCTAssertTrue(PageLinks.opens(try XCTUnwrap(URL(string: ok))), ok)
        }
        for no in ["http://shop.example", "tel:+15551234", "sms:+15551234", "bank://pay?to=x", "market://details?id=x", "mailto:a@b.c",
                   "javascript:alert(1)", "https:no-host", "https://shop.example/%E2%80%AEgpj.exe", "https://shop%20example.com/",
                   "https://shop.example/%E2%81%A6x%E2%81%A9", "https://shop.example/%0Anext", "https://shop.example/%E2%80%A8x",
                   "https://shop.example/a%C2%A0b", "https://shop.example/a%E3%80%80b", "https://shop.example/s?q=a%E2%80%89b",
                   // An escape that doesn't decode: an invalid UTF-8 byte before a hidden code point, alone, or a cut-off sequence.
                   "https://shop.example/%FF%E2%80%AE.exe", "https://shop.example/%FF", "https://shop.example/s?q=%C3", "https://shop.example/%E2%80"] {
            if let url = URL(string: no) { XCTAssertFalse(PageLinks.opens(url), no) }
        }
    }

    /// What a tap asks: a link that won't open says so in any answer; a clean https one asks only from a page turn or in an
    /// answer still arriving, and otherwise opens as before.
    func testWhatATapAsks() throws {
        let clean = try XCTUnwrap(URL(string: "https://shop.example/a"))
        XCTAssertNil(PageLinks.ask(clean, pageTurn: false, live: false), "a clean https link in a plain answer opens as before")
        XCTAssertEqual(PageLinks.ask(clean, pageTurn: true, live: false), .pageTurn)
        XCTAssertEqual(PageLinks.ask(clean, pageTurn: false, live: true), .live)
        XCTAssertEqual(PageLinks.ask(clean, pageTurn: true, live: true), .pageTurn, "a page turn's line wins")
        for no in ["http://shop.example", "tel:+15551234", "bank://pay?to=x", "mailto:a@b.c", "https://shop.example/%E2%80%AEx",
                   "https://shop.example/%0Ax"] {
            let url = try XCTUnwrap(URL(string: no))
            for (page, live) in [(false, false), (true, false), (false, true)] {
                XCTAssertEqual(PageLinks.ask(url, pageTurn: page, live: live), .blocked, "\(no) won't open, page \(page), live \(live)")
            }
        }
    }

    /// Each question's title and line, in English, with the address whole and left to right in each.
    func testEachQuestionsWords() throws {
        let url = try XCTUnwrap(URL(string: "tel:+15551234"))
        let shown = PageLinks.shown(url)
        XCTAssertEqual(PageLinks.title(.blocked), "This link won't open")
        XCTAssertEqual(PageLinks.title(.pageTurn), "Open this link?")
        XCTAssertEqual(PageLinks.title(.live), "Open this link?")
        XCTAssertEqual(PageLinks.body(.blocked, url), "tafs opens only secure web pages from a chat. This link goes to: \(shown)")
        XCTAssertEqual(PageLinks.body(.pageTurn, url), "It came from a page Coach read. It goes to: \(shown)")
        XCTAssertEqual(PageLinks.body(.live, url), "This answer is still being written. This link goes to: \(shown)")
        XCTAssertEqual(PageLinks.confirmBody(url), PageLinks.body(.pageTurn, url))
    }

    /// In Arabic, the line that won't open keeps the address whole and in order too.
    func testInArabicTheBlockedAddressKeepsItsOrder() throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        AppLanguage.choose("ar", defaults: defaults)
        let url = try XCTUnwrap(URL(string: "sms:+15551234?body=pay"))
        let line = PageLinks.body(.blocked, url)
        XCTAssertFalse(line.hasPrefix("tafs opens only"), "the Arabic line")
        XCTAssertTrue(line.contains("\u{2066}sms:+15551234?body=pay\u{2069}"))
    }
}
