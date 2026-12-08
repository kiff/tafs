import XCTest
import SwiftUI
@testable import Tafs

/// Links in an answer as the chat draws them (`ChatLinks`) and what a tap on one asks (`PageLinks.ask`, `.message`): only a
/// clean `https` address with no user or password in it and no host of tafs' own opens; every link in a taf's answer asks;
/// the question names the real site; a bare address is made a link, shown readable, and opens exactly as written.
@MainActor
final class ChatLinksTests: XCTestCase {
    private func url(_ s: String) throws -> URL { try XCTUnwrap(URL(string: s), s) }

    /// The links a drawn answer carries, as (words shown, address inside).
    private func links(_ text: AttributedString) -> [(String, URL?)] {
        text.runs.compactMap { run in
            run.link.map { (String(text[run.range].characters), ChatLinks.unsealed($0)) }
        }
    }

    private func drawn(_ markdown: String) -> AttributedString {
        ChatLinks.drawn(MarkdownBlock.inline(markdown))
    }

    // MARK: What opens

    /// Another scheme never opens: `javascript:`, `intent:`, `data:`, `file:`, `content:`, `tel:`, `mailto:`, plain `http`.
    func testOnlyHttpsOpens() throws {
        for no in ["javascript:alert(1)", "intent://scan/#Intent;scheme=zxing;end", "data:text/html,<b>x</b>", "file:///etc/hosts",
                   "content://contacts/people/1", "tel:+15551234", "mailto:a@shop.example", "http://www.otto.de/"] {
            guard let u = URL(string: no) else { continue }
            XCTAssertEqual(ChatLinks.refusal(u), .notSecure, no)
            XCTAssertEqual(PageLinks.ask(u, pageTurn: false, live: false, taf: true), .blocked, no)
        }
        XCTAssertNil(ChatLinks.refusal(try url("https://www.otto.de/suche/55%20zoll%20fernseher/")))
    }

    /// A host holding a code point a browser drops is refused, written or escaped, whatever site it spells: a combining
    /// grapheme joiner, a variation selector, a Hangul filler.
    func testAHostWithAHiddenCodePointIsRefused() throws {
        for scalar in ["\u{034F}", "\u{FE0F}", "\u{3164}", "\u{180B}", "\u{FFA0}"] {
            let escaped = scalar.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? scalar
            for host in ["sh\(escaped)op.example", "sh\(scalar)op.example"] {
                guard let u = URL(string: "https://\(host)/a") else { continue }
                // Where Foundation already dropped it on parsing, the address is the site it reads as: nothing to refuse.
                let kept = (u.host?.removingPercentEncoding ?? u.host ?? "").unicodeScalars.contains { String($0) == scalar }
                guard kept else { continue }
                XCTAssertTrue(ChatLinks.hidesCodePoints(u), host)
                XCTAssertEqual(ChatLinks.refusal(u), .notSecure, host)
                XCTAssertEqual(PageLinks.ask(u, pageTurn: false, live: false, taf: true), .blocked, host)
            }
        }
        XCTAssertFalse(ChatLinks.hidesCodePoints(try url("https://www.otto.de/suche/55%20zoll%20fernseher/")))
        XCTAssertFalse(ChatLinks.hidesCodePoints(try url("https://xn--bcher-kva.de/")))
        // A host escape that doesn't decode hides what follows it, so it counts as hiding.
        let undecodable = try XCTUnwrap(URL(string: "https://shop%FF%E2%80%AE.example/"), "the address parses, so the checks below run")
        XCTAssertTrue(ChatLinks.hidesCodePoints(undecodable))
        XCTAssertFalse(PageLinks.opens(undecodable))
        XCTAssertEqual(ChatLinks.refusal(undecodable), .notSecure)
    }

    /// A user or password in the address is refused outright, and the question names the host it would really reach.
    func testAUserInTheAddressIsRefusedAndTheRealHostNamed() throws {
        let u = try url("https://otto.de@evil.example/login")
        XCTAssertEqual(ChatLinks.refusal(u), .notSecure)
        XCTAssertEqual(PageLinks.ask(u, pageTurn: false, live: false, taf: true), .blocked)
        let said = PageLinks.message(.blocked, u)
        XCTAssertTrue(said.hasPrefix("\u{2066}evil.example\u{2069}\n\n"), said)
        XCTAssertEqual(ChatLinks.refusal(try url("https://a:b@shop.example/")), .notSecure)
    }

    /// tafs' own scheme and its services' hosts never open from a chat, subdomains included: KIFF's, planque's, tafs cloud's
    /// and its stream's.
    func testTafsOwnLinksAreRefused() throws {
        var own = ["tafs://open", "https://kiff.dev/", "https://app.kiff.dev/approve?id=1", "https://planque.kiff.dev/signed-in",
                   "https://KIFF.DEV./x", TafsCloud.defaultURL.absoluteString + "/tafs", PlanqueClient.defaultURL.absoluteString]
        own.append(TafsCloud.defaultStreamURL.absoluteString + "/run")
        for s in own {
            let u = try url(s)
            XCTAssertEqual(ChatLinks.refusal(u), .own, s)
            XCTAssertEqual(PageLinks.ask(u, pageTurn: false, live: false), .blockedSelf, s)
        }
        // However the host is spelled, it's compared as a browser resolves it.
        for s in ["https://planque%2Ekiff%2Edev/approve", "https://planque%252Ekiff%252Edev/x", "https://KIFF.DEV./x",
                  "https://%6B%69%66%66.dev/", "https://planque.kiff.dev../x"] {
            guard let u = URL(string: s) else { continue }
            XCTAssertEqual(ChatLinks.refusal(u), .own, s)
        }
        XCTAssertEqual(ChatLinks.comparable("planque%2Ekiff%2Edev"), "planque.kiff.dev")
        XCTAssertEqual(ChatLinks.comparable("planque%252Ekiff%252Edev"), "planque.kiff.dev")
        XCTAssertEqual(ChatLinks.comparable("KIFF.DEV."), "kiff.dev")
        XCTAssertEqual(ChatLinks.comparable("\u{FF4B}\u{FF49}\u{FF46}\u{FF46}\u{3002}dev"), "kiff.dev", "fullwidth letters and an ideographic full stop")
        XCTAssertEqual(ChatLinks.comparable("app\u{FF0E}kiff\u{FF61}dev"), "app.kiff.dev")
        // Code points a browser's host parsing drops: a soft hyphen, a zero-width space, a byte-order mark, a word joiner,
        // a combining grapheme joiner. Each of these hosts resolves to kiff.dev in a browser.
        for escaped in ["ki%C2%ADff.dev", "ki%E2%80%8Bff.dev", "kiff%EF%BB%BF.dev", "kiff%E2%81%A0.dev", "ki%CD%8Fff.dev"] {
            XCTAssertEqual(ChatLinks.comparable(escaped), "kiff.dev", escaped)
            if let u = URL(string: "https://\(escaped)/x") { XCTAssertEqual(ChatLinks.refusal(u), .own, escaped) }
        }
        XCTAssertNil(ChatLinks.refusal(try url("https://notkiff.dev/")), "a host that only ends in the same letters isn't ours")
        XCTAssertNil(ChatLinks.refusal(try url("https://kiff.dev.shop.example/")))
        XCTAssertEqual(PageLinks.title(.blockedSelf), "This link won't open")
        XCTAssertEqual(PageLinks.body(.blockedSelf, try url("https://kiff.dev/")),
                       "A link in a chat never opens tafs itself. This link goes to: \u{2066}https://kiff.dev/\u{2069}")
    }

    // MARK: What a tap asks

    /// Every clean link in a taf's answer asks; Coach's asks only from a page turn or while it's still arriving.
    func testATafsAnswerAlwaysAsks() throws {
        let otto = try url("https://www.otto.de/suche/55%20zoll%20fernseher/")
        XCTAssertEqual(PageLinks.ask(otto, pageTurn: false, live: false, taf: true), .plain)
        XCTAssertEqual(PageLinks.ask(otto, pageTurn: true, live: false, taf: true), .taf)
        XCTAssertNil(PageLinks.ask(otto, pageTurn: false, live: false, taf: false), "Coach's plain answer opens as before")
        XCTAssertEqual(PageLinks.title(.plain), "Open this link?")
        XCTAssertEqual(PageLinks.body(.plain, otto),
                       "This link opens in your browser. It goes to: \u{2066}https://www.otto.de/suche/55%20zoll%20fernseher/\u{2069}")
        XCTAssertEqual(PageLinks.body(.taf, otto),
                       "It came from a page this taf read. It goes to: \u{2066}https://www.otto.de/suche/55%20zoll%20fernseher/\u{2069}")
        XCTAssertTrue(PageLinks.message(.plain, otto).hasPrefix("\u{2066}otto.de\u{2069}\n\n"))
    }

    /// The site the question names is the registrable part of the host, so a subdomain can't pass for another site.
    func testTheSiteNamedIsTheRegistrableDomain() {
        XCTAssertEqual(ChatLinks.registrable("otto.de.evil.example"), "evil.example")
        XCTAssertEqual(ChatLinks.registrable("otto.de"), "otto.de")
        XCTAssertEqual(ChatLinks.registrable("www.amazon.co.uk"), "amazon.co.uk")
        XCTAssertEqual(ChatLinks.registrable("a.b.shop.com.au"), "shop.com.au")
        XCTAssertEqual(ChatLinks.registrable("192.168.1.10"), "192.168.1.10")
        XCTAssertEqual(ChatLinks.registrable("otto.github.io"), "otto.github.io", "anyone publishes under github.io")
        XCTAssertEqual(ChatLinks.registrable("a.evil.github.io"), "evil.github.io")
        XCTAssertEqual(ChatLinks.registrable("github.io"), "github.io")
    }

    /// A label that mixes scripts shows as punycode; one script, or plain ASCII, as written.
    func testAMixedScriptHostShowsAsPunycode() throws {
        XCTAssertFalse(ChatLinks.singleScript("pаypal"), "a Cyrillic а among Latin letters")
        XCTAssertTrue(ChatLinks.singleScript("bücher"))
        XCTAssertTrue(ChatLinks.singleScript("пример"))
        XCTAssertTrue(ChatLinks.singleScript("例え"))
        XCTAssertEqual(Punycode.encode("pаypal"), "pypal-4ve")
        XCTAssertEqual(Punycode.encode("аpple"), "pple-43d")
        XCTAssertEqual(Punycode.encode("bücher"), "bcher-kva")
        XCTAssertEqual(Punycode.encode("日本語"), "wgv71a119e")
        XCTAssertEqual(ChatLinks.host(try url("https://xn--pypal-4ve.com/")), "xn--pypal-4ve.com")
        // However Foundation keeps a Unicode host, the mixed label reaches the question as punycode.
        if let u = URL(string: "https://p\u{0430}ypal.com/") {
            XCTAssertEqual(ChatLinks.host(u), "xn--pypal-4ve.com")
        }
    }

    // MARK: How it's drawn

    /// A bare address becomes a link, shown host first and decoded, and opens exactly as written.
    func testABareAddressIsLinkedAndShownReadable() throws {
        let text = drawn("Found it: https://www.otto.de/suche/55%20zoll%20fernseher/. Want more?")
        XCTAssertEqual(String(text.characters), "Found it: otto.de/suche/55 zoll fernseher. Want more?")
        let found = links(text)
        XCTAssertEqual(found.count, 1)
        XCTAssertEqual(found.first?.0, "otto.de/suche/55 zoll fernseher")
        XCTAssertEqual(found.first?.1?.absoluteString, "https://www.otto.de/suche/55%20zoll%20fernseher/", "opened as written")
    }

    /// A link's words are kept; words that are its own address are shown readable; words that name another site get the
    /// real one after them.
    func testALinksWordsAndTheRealSite() throws {
        XCTAssertEqual(String(drawn("[Otto: 55 zoll fernseher](https://www.otto.de/suche/55%20zoll%20fernseher/)").characters),
                       "Otto: 55 zoll fernseher")
        XCTAssertEqual(String(drawn("[https://www.otto.de/a%20b?x=1](https://www.otto.de/a%20b?x=1)").characters), "otto.de/a b?…")
        let lying = drawn("[otto.de](https://evil.example/otto)")
        XCTAssertEqual(String(lying.characters), "otto.de (evil.example)")
        XCTAssertTrue(links(lying).allSatisfy { $0.1?.host == "evil.example" }, "both parts open the real address, after asking")
    }

    /// A character the reader can't see never stops a link's words naming their host, and with it the real site's note: one
    /// from each run of default-ignorable code points, and other format or control characters. A space still ends the host.
    func testAHiddenCharacterNeverHidesTheRealSite() throws {
        let hidden: [UInt32] = [0x00AD, 0x034F, 0x061C, 0x115F, 0x17B4, 0x180B, 0x200B, 0x200E, 0x202E, 0x2060, 0x2066, 0x3164,
                                0xFE0F, 0xFEFF, 0xFFA0, 0xFFF0, 0x1BCA0, 0x1D173, 0xE0001, 0x0007, 0x0600]
        for v in hidden {
            let c = String(Character(Unicode.Scalar(v)!))
            XCTAssertEqual(ChatLinks.namedHost("paypal\(c).com"), "paypal.com", String(v, radix: 16))
            let lying = drawn("[paypal\(c).com](https://evil.example)")
            XCTAssertEqual(String(lying.characters), "paypal\(c).com (evil.example)", String(v, radix: 16))
        }
        XCTAssertNil(ChatLinks.namedHost("paypal .com"))
        XCTAssertNil(ChatLinks.namedHost("paypal\u{00A0}.com"))
    }

    /// Every link in an answer carries its address sealed, so the system has nothing to preview or open by itself; one that
    /// won't open stays a link so its question can say why, but opens nothing.
    func testEveryLinkIsSealed() throws {
        let text = drawn("[call](tel:+15551234) and [shop](https://shop.example/a) and https://kiff.dev/x")
        let found = links(text)
        XCTAssertEqual(found.map(\.0), ["call", "shop", "kiff.dev/x"])
        for run in text.runs { if let link = run.link { XCTAssertEqual(link.scheme, ChatLinks.scheme) } }
        XCTAssertEqual(found.map { $0.1?.absoluteString }, ["tel:+15551234", "https://shop.example/a", "https://kiff.dev/x"])
    }

    /// Sealing keeps the address exactly, query, fragment and percent-escapes included; anything else isn't unsealed.
    func testSealingKeepsTheAddressExactly() throws {
        for s in ["https://shop.example/a?b=1&c=%2F#frag", "https://www.otto.de/suche/55%20zoll%20fernseher/", "tel:+15551234"] {
            XCTAssertEqual(ChatLinks.unsealed(ChatLinks.sealed(try url(s)))?.absoluteString, s)
        }
        XCTAssertNil(ChatLinks.unsealed(try url("https://shop.example/")))
    }

    /// The shown address is capped, and keeps no direction or control character.
    func testTheShownAddressIsCappedAndClean() throws {
        let long = try url("https://shop.example/" + String(repeating: "abcdefghij/", count: 10))
        let shown = ChatLinks.shown(long)
        XCTAssertEqual(shown.count, ChatLinks.cap)
        XCTAssertTrue(shown.hasPrefix("shop.example/abcdefghij/"))
        XCTAssertTrue(shown.hasSuffix("…"))
        XCTAssertEqual(ChatLinks.shown(try url("https://shop.example/a%E2%80%AEb")), "shop.example/ab")
    }

    /// The owner's own words aren't touched: `MarkdownText` draws an answer's links only when told it's an answer.
    func testOnlyAnAnswerIsDrawnSo() {
        let owner = MarkdownText("see https://shop.example/a")
        XCTAssertEqual(String(owner.blocks[0].text.characters), "see https://shop.example/a")
        let answer = MarkdownText("see https://shop.example/a", answer: true)
        XCTAssertEqual(String(answer.blocks[0].text.characters), "see shop.example/a")
    }
}
