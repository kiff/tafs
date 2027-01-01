import Combine
import CryptoKit
import LocalAuthentication
import XCTest
@testable import Tafs

/// Counts Face ID prompts apart from the signatures made without asking again.
@MainActor
final class FaceIDSigner: ApprovalSigning {
    var prompts: [String] = []
    /// What each prompt said, in order: the reason the person reads in the Face ID or Touch ID sheet.
    var reasons: [String] = []
    var quiet: [String] = []
    var refuse = false
    /// The prompt's own error, such as `LAError(.userCancel)` for a prompt the person closed.
    var throwing: Error?
    /// What the person does while the prompt is up, once: another tap in the app while Face ID asks.
    var during: (@MainActor () -> Void)?

    var publicKeyDER: Data { Data([0x30, 0x59, 0x01]) }

    func sign(_ message: Data, reason: String) async throws -> String {
        if let throwing { throw throwing }
        if refuse { throw ApprovalSigner.SignerError.notAuthenticated }
        prompts.append(String(decoding: message, as: UTF8.self))
        reasons.append(reason)
        if let during {
            self.during = nil
            await during()
        }
        return "signature"
    }

    func signConfirmed(_ message: Data) throws -> String {
        quiet.append(String(decoding: message, as: UTF8.self))
        return "signature"
    }

    /// The prompts that took Face ID or Touch ID only (`grants`), since what they sign widens what a taf can reach.
    var granting: [String] = []

    func sign(_ message: Data, reason: String, grants: Bool) async throws -> String {
        if grants { granting.append(String(decoding: message, as: UTF8.self)) }
        return try await sign(message, reason: reason)
    }
}

/// The vendor's sign-in page, played by the test: it answers with `callback`.
@MainActor
final class StubVendor: VendorSigningIn {
    var opened: [URL] = []
    var callback: URL?
    var cancel = false
    /// What happens while the owner is on the vendor's page, such as the app's refresh
    /// when it comes back to the front.
    var meanwhile: (@MainActor () async -> Void)?

    func signIn(at url: URL) async throws -> URL {
        opened.append(url)
        await meanwhile?()
        if cancel { throw VendorSignIn.SignInError.cancelled }
        return try XCTUnwrap(callback)
    }
}

/// planque's phone API (contract 2 on kiff/planque#1), and connecting a taf's tools
/// through it (#51). The vectors were made with planque's own Go code.
@MainActor
final class PlanqueTests: XCTestCase {
    // MARK: What planque checks

    /// A paused connection says planque's words for it, in the person's language, and never the pause's English `why`, which
    /// carries the vendor and the raw tool name and is for the log and Coach: the app has no field for it, so whatever
    /// planque puts there can't reach a screen (the paused-grant leak, before wave 1a).
    func testAPausedGrantsWhyNeverReachesThePerson() throws {
        let why = "Google Sheets changed GOOGLESHEETS_BATCH_UPDATE since you approved it"
        let json = Self.grantJSONFor(status: "paused")
            .replacingOccurrences(of: #""status":"paused","#,
                                  with: #""status":"paused","status_words":"Pausiert · Werkzeug geändert · erneut verbinden, um es zu genehmigen","paused":{"kind":"changed","why":"\#(why)"},"why":"\#(why)","#)
        let grant = try KIFFClient.decoder.decode(PlanqueClient.Grant.self, from: Data(json.utf8))
        XCTAssertEqual(grant.statusWords, "Pausiert · Werkzeug geändert · erneut verbinden, um es zu genehmigen")
        XCTAssertEqual(grant.signedOutWords, grant.statusWords, "the status line is planque's words")
        // Nothing the app reads from the grant carries a word of the English why.
        for shown in [grant.statusWords, grant.signedOutWords, grant.reason, grant.health?.words].compactMap({ $0 }) {
            for word in ["changed", "GOOGLESHEETS", "approved", "Google Sheets"] {
                XCTAssertFalse(shown.contains(word), "\(word) in \(shown)")
            }
        }
    }

    /// planque's device.Message for the same inputs, byte for byte.
    func testMessageIsPlanques() {
        let base = URL(string: "https://planque.kiff.dev/")!
        let approve = PlanqueClient.message(base: base, tenant: "t_01", method: "POST", uri: "/v1/accounts/t_01/grants/g_01/approve",
                                            body: Data(#"{"digest":"abc"}"#.utf8), signedAt: "2026-10-17T10:00:00Z")
        XCTAssertEqual(String(decoding: approve, as: UTF8.self),
                       "planque.request.v1\nhttps://planque.kiff.dev\nt_01\nPOST\n/v1/accounts/t_01/grants/g_01/approve\n"
                       + "7920738f0c11207c12d8c7a665ce2da4a76564241191aebe12cfeb5ea9756972\n2026-10-17T10:00:00Z")
        let read = PlanqueClient.message(base: base, tenant: "t_01", method: "GET", uri: "/v1/accounts/t_01/grants",
                                         body: Data(), signedAt: "2026-10-17T10:00:00Z")
        XCTAssertEqual(String(decoding: read, as: UTF8.self),
                       "planque.request.v1\nhttps://planque.kiff.dev\nt_01\nGET\n/v1/accounts/t_01/grants\n"
                       + "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855\n2026-10-17T10:00:00Z")
    }

    /// planque's jcs tests (RFC 8785 §3.2.2, UTF-16 key order, nesting).
    func testCanonicalIsPlanques() throws {
        let cases: [(String, String)] = [
            (#"{"numbers":[333333333.33333329,1E30,4.50,2e-3,0.000000000000000000000000001],"string":"\u20ac$\u000F\u000aA'\u0042\u0022\u005c\\\"\/","literals":[null,true,false]}"#,
             #"{"literals":[null,true,false],"numbers":[333333333.3333333,1e+30,4.5,0.002,1e-27],"string":"€$\u000f\nA'B\"\\\\\"/"}"#),
            (#"{"\ud83d\ude00":1,"\ufb33":2,"a":3}"#, #"{"a":3,"😀":1,"דּ":2}"#),
            (#"{"b":{"z":1,"a":[1,2]},"a":"x"}"#, #"{"a":"x","b":{"a":[1,2],"z":1}}"#),
        ]
        for (input, want) in cases {
            XCTAssertEqual(String(decoding: try JCS.canonical(Data(input.utf8)), as: UTF8.self), want, input)
        }
    }

    func testNumbersPrintAsECMAScript() throws {
        let cases: [(Double, String)] = [
            (0, "0"), (1, "1"), (-1, "-1"), (100, "100"), (1e21, "1e+21"), (1e20, "100000000000000000000"),
            (0.000001, "0.000001"), (0.0000001, "1e-7"), (123.456, "123.456"), (9007199254740991, "9007199254740991"),
            (5e-324, "5e-324"), (Double.greatestFiniteMagnitude, "1.7976931348623157e+308"), (-0.0, "0"), (1.5, "1.5"),
        ]
        for (d, want) in cases { XCTAssertEqual(try JCS.ecmaScript(d), want, "\(d)") }
    }

    /// The same refusals as planque's and KIFF's.
    func testUnsafeIntegersAreRefused() throws {
        for input in [#"{"id":9007199254740992}"#, #"{"id":9007199254740993}"#, #"{"a":[{"id":-9007199254740993}]}"#] {
            XCTAssertThrowsError(try JCS.canonical(Data(input.utf8)), input)
        }
        XCTAssertNoThrow(try JCS.canonical(Data(#"{"id":9007199254740991,"f":1e300}"#.utf8)))
    }

    /// A grant request, and its digest as planque computes it.
    static let request = #"{"v":"planque.grant.v1","grant":"g_01","tenant":"t_01","server":"https://mcp.stripe.com","sign_in_at":"https://access.stripe.com","agent":"refunds","tools":[{"tool":"create_refund","name":"refund_payment","amount_argument":"amount","amount_unit":"EUR","amount_scale":2,"fixed_arguments":{"reason":"requested_by_customer","metadata.n":1.50,"big":1e30}},{"tool":"list_payments","read_only":true}],"asked_by":"setup-agent","created_at":"2026-10-17T10:00:00Z","note":"é😀\u000f"}"#
    static let digest = "6bc63ba1c1235801b7ddcb66a2e66947faefdd819e0ac0bb669062a063c048a3"

    func testDigestIsPlanques() throws {
        let canonical = try JCS.canonical(Data(Self.request.utf8))
        XCTAssertEqual(String(decoding: canonical, as: UTF8.self),
                       #"{"agent":"refunds","asked_by":"setup-agent","created_at":"2026-10-17T10:00:00Z","grant":"g_01","note":"é😀\u000f","server":"https://mcp.stripe.com","sign_in_at":"https://access.stripe.com","tenant":"t_01","tools":[{"amount_argument":"amount","amount_scale":2,"amount_unit":"EUR","fixed_arguments":{"big":1e+30,"metadata.n":1.5,"reason":"requested_by_customer"},"name":"refund_payment","tool":"create_refund"},{"read_only":true,"tool":"list_payments"}],"v":"planque.grant.v1"}"#)
        XCTAssertEqual(SHA256.hash(data: canonical).map { String(format: "%02x", $0) }.joined(), Self.digest)
    }

    /// The signed text in the person's language (v2): with `digest_v: 2`, the digest covers
    /// `{"lang", "request", "text"}`, so the words shown and their language are what's signed. The
    /// expected digest here was computed apart from this app (sorted-key JSON of strings, ints and
    /// booleans, where JCS gives the same bytes).
    static let v2Request = #"{"v":"planque.grant.v1","grant":"g_02","tenant":"t_01","server":"https://mcp.qonto.com/mcp","agent":"books","tools":[{"tool":"list_invoices","read_only":true}],"asked_by":"setup-agent","created_at":"2026-11-11T16:00:00Z"}"#
    static let v2Text = "books pourra lire vos factures sur mcp.qonto.com"
    static let v2Digest = "f1ca3ab371ecf97a82d134204e4931ef39ea474b7cd6a3e233b36f97499fbb32"

    static func v2Grant(digest: String = PlanqueTests.v2Digest, lang: String? = "fr", text: String = PlanqueTests.v2Text, version: String = "2") -> String {
        #"{"id":"g_02","status":"pending","text":"\#(text)",\#(lang.map { #""lang":"\#($0)","# } ?? "")"digest_v":\#(version),"digest":"\#(digest)","request":\#(v2Request),"audience":"https://planque.kiff.dev/mcp/t_01/g_02","vendor":"Qonto","events":[]}"#
    }

    func testTheV2DigestCoversTheWordsAndTheirLanguage() throws {
        let covered = try XCTUnwrap(PlanqueClient.digestCovers(JCS.parse(Data(Self.v2Grant().utf8))))
        XCTAssertEqual(String(decoding: try JCS.canonical(covered), as: UTF8.self),
                       #"{"lang":"fr","request":{"agent":"books","asked_by":"setup-agent","created_at":"2026-11-11T16:00:00Z","grant":"g_02","server":"https://mcp.qonto.com/mcp","tenant":"t_01","tools":[{"read_only":true,"tool":"list_invoices"}],"v":"planque.grant.v1"},"text":"books pourra lire vos factures sur mcp.qonto.com"}"#)
        // Without digest_v, the request alone, as before.
        let v1 = try XCTUnwrap(PlanqueClient.digestCovers(JCS.parse(Data(#"{"id":"g_01","request":\#(Self.request)}"#.utf8))))
        XCTAssertEqual(v1, try JCS.parse(Data(Self.request.utf8)))
        // A version this app doesn't know, or v2 without its language: nothing is covered, so nothing matches.
        XCTAssertNil(PlanqueClient.digestCovers(try JCS.parse(Data(Self.v2Grant(version: "3").utf8))))
        XCTAssertNil(PlanqueClient.digestCovers(try JCS.parse(Data(Self.v2Grant(lang: nil).utf8))))
    }

    /// Each grant is checked against planque's entry at its own position, never one found by id: two entries
    /// with one id, the second a different request carrying the first's digest, would otherwise show the second
    /// as matching, and approving it would sign what wasn't shown. A repeated id matches nothing.
    func testARepeatedIdMatchesNothingAndEachGrantIsCheckedAtItsOwnPosition() async throws {
        let (_, planque, _) = clients()
        planque.tenant = "t_01"
        planque.signer = { _ in "sig" }
        planque.deviceID = "dev_phone01"
        let first = Self.grantJSONFor("g_01")
        let other = Self.grantJSONFor("g_01").replacingOccurrences(of: #""agent":"refunds""#, with: #""agent":"payouts""#)
        XCTAssertNotEqual(first, other, "another request, under the first's id and digest")

        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(first),\#(other)]}"#)
        let repeated = try await planque.grants()
        XCTAssertEqual(repeated.map(\.digestMatches), [false, false], "a repeated id: nothing matches, nothing is signed")

        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(first),\#(other.replacingOccurrences(of: #""id":"g_01""#, with: #""id":"g_02""#))]}"#)
        let distinct = try await planque.grants()
        XCTAssertEqual(distinct.map(\.id), ["g_01", "g_02"])
        XCTAssertEqual(distinct.map(\.digestMatches), [true, false], "each against its own bytes: the second request isn't the first's digest")
    }

    /// A computer that reads planque in another language than this phone asks with that language's digest (`digest_v` 2 covers
    /// the words): the phone reads the grant by that digest (kiff/planque#1010), works it out again over the words that came,
    /// and shows them as they are, said to be in that language. Fails when a digest the phone didn't work out itself is drawn
    /// (plant: `askedGrant` without its digest check), or when the language line is left out (plant: `otherLanguage` nil).
    func testAnAsksGrantIsReadInTheWordsOfItsDigest() async throws {
        let (_, planque, _) = clients()
        planque.tenant = "t_01"
        planque.signer = { _ in "sig" }
        planque.deviceID = "dev_phone01"
        var entry = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(Self.grantJSONFor("g_01").utf8)) as? [String: Any])
        entry["digest_v"] = 2
        entry["lang"] = "fr"
        entry["text"] = "Se connecter à Gmail."
        entry["digest"] = "PLACEHOLDER"
        let unsigned = String(decoding: try JSONSerialization.data(withJSONObject: entry), as: UTF8.self)
        let covers = try XCTUnwrap(PlanqueClient.digestCovers(try JCS.parse(Data(unsigned.utf8))))
        let french = SHA256.hash(data: try JCS.canonical(covers)).map { String(format: "%02x", $0) }.joined()
        XCTAssertNotEqual(french, Self.digest, "the words are covered: another language, another digest")
        let listed = unsigned.replacingOccurrences(of: "PLACEHOLDER", with: french)
        StubProtocol.responses["GET /v1/accounts/t_01/grants?grant=g_01&digest=\(french)"] = (200, #"{"grants":[\#(listed)]}"#)

        let read = try await planque.grant("g_01", digest: french)
        let grant = try XCTUnwrap(AppModel.askedGrant(read, digest: french), "worked out again here: the ask's own digest")
        XCTAssertEqual(grant.text, "Se connecter à Gmail.", "planque's French words, shown as they are")
        XCTAssertEqual(grant.wordsLang, "fr")
        XCTAssertEqual(ComputerAskCard.otherLanguage(grant.wordsLang, phone: "de"),
                       Locale(identifier: "de").localizedString(forLanguageCode: "fr"), "said to be in French, in German")
        XCTAssertNil(ComputerAskCard.otherLanguage("fr", phone: "fr-CA"), "the phone's own language: no line")
        XCTAssertNil(ComputerAskCard.otherLanguage(nil, phone: "de"), "no language named: no line")

        // Never drawn: another digest than the ask's, or words this phone couldn't work its digest out over.
        XCTAssertNil(AppModel.askedGrant(read, digest: String(repeating: "c", count: 64)), "another digest than the ask's")
        var unchecked = try XCTUnwrap(read)
        unchecked.digestMatches = false
        XCTAssertNil(AppModel.askedGrant(unchecked, digest: french), "words that don't check here")
        XCTAssertNil(AppModel.askedGrant(nil, digest: french), "nothing answered")

        // planque refuses a digest that isn't one of this grant's words: nothing is shown in its place.
        let other = String(repeating: "d", count: 64)
        StubProtocol.responses["GET /v1/accounts/t_01/grants?grant=g_01&digest=\(other)"] = (404, #"{"error":"digest_not_this"}"#)
        do {
            _ = try await planque.grant("g_01", digest: other)
            XCTFail("refused")
        } catch PlanqueClient.PlanqueError.server(let status, _, _) {
            XCTAssertEqual(status, 404)
        }
    }

    /// A computer's ask for a connection's approve (3.1) names it in JCS bytes: the digest alone for a grant with no profile,
    /// and nothing for one whose digest doesn't match. KIFF closes the ask on a signed approve with the same digest.
    func testAnAskedApproveBodyIsThisPhonesOwnInJCSBytes() async throws {
        let (_, planque, _) = clients()
        planque.tenant = "t_01"
        planque.signer = { _ in "sig" }
        planque.deviceID = "dev_phone01"
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(Self.grantJSONFor("g_01"))]}"#)
        let read = try await planque.grants()
        let grant = try XCTUnwrap(read.first)
        XCTAssertTrue(grant.digestMatches)
        XCTAssertEqual(String(decoding: try PlanqueClient.askedApproveBody(grant), as: UTF8.self), #"{"digest":"\#(Self.digest)"}"#)
        var unmatched = grant
        unmatched.digestMatches = false
        XCTAssertThrowsError(try PlanqueClient.askedApproveBody(unmatched), "a digest that doesn't match is never asked")

        // The phone's frame for a computer's ask: only its own read, on its own account, with the ask's bytes its own.
        func ask(_ body: String) -> Ask {
            Ask(id: "a", method: "POST", url: "https://planque.kiff.dev/v1/accounts/t_01/grants/g_01/approve", body: body,
                bodySha256: SHA256.hash(data: Data(body.utf8)).map { String(format: "%02x", $0) }.joined())
        }
        let mine = ask(#"{"digest":"\#(Self.digest)"}"#)
        XCTAssertEqual(AppModel.grantAskFrame(grant, ask: mine, tenant: "t_01", own: "t_01")?.id, "g_01", "its own bytes: drawn")
        XCTAssertNil(AppModel.grantAskFrame(grant, ask: ask(#"{"digest":"\#(String(repeating: "b", count: 64))"}"#), tenant: "t_01", own: "t_01"),
                     "another digest than this phone's own: Decline only")
        XCTAssertNil(AppModel.grantAskFrame(grant, ask: mine, tenant: "t_02", own: "t_01"), "another account's grant")
        XCTAssertNil(AppModel.grantAskFrame(nil, ask: mine, tenant: "t_01", own: "t_01"), "a grant this phone didn't read")
        XCTAssertNil(AppModel.grantAskFrame(unmatched, ask: mine, tenant: "t_01", own: "t_01"), "planque's digest doesn't match")

        // A computer's new sign-in: drawn only for a grant planque signs in again fresh, its approve body this phone's own,
        // and the list it brings back non-empty with this phone's own hash of it the ask's.
        var fresh = grant
        fresh.reconnect = "fresh"
        fresh.freshMoves = [FreshMove(id: "g_01", taf: "Refunds"), FreshMove(id: "g_02", taf: "Invoices")]
        let listHash = FreshMoves.sha256(fresh.freshMoves!)
        func freshAsk(_ body: String) -> Ask {
            Ask(id: "f", method: "POST", url: "https://planque.kiff.dev/v1/accounts/t_01/grants/g_01/connect-fresh", body: body,
                bodySha256: SHA256.hash(data: Data(body.utf8)).map { String(format: "%02x", $0) }.joined())
        }
        let asked = freshAsk(#"{"digest":"\#(Self.digest)","with_sha256":"\#(listHash)"}"#)
        let framed = AppModel.freshAskFrame(fresh, moves: fresh.freshMoves, ask: asked, tenant: "t_01", own: "t_01")
        XCTAssertEqual(framed?.0.id, "g_01", "its own bytes and its own list: drawn")
        XCTAssertEqual(framed?.1.map(\.id), ["g_01", "g_02"])
        XCTAssertNil(AppModel.freshAskFrame(fresh, moves: fresh.freshMoves, ask: freshAsk(#"{"digest":"\#(Self.digest)","with_sha256":"\#(String(repeating: "f", count: 64))"}"#),
                                            tenant: "t_01", own: "t_01"), "a list this phone didn't draw: Decline only")
        XCTAssertNil(AppModel.freshAskFrame(grant, moves: fresh.freshMoves, ask: asked, tenant: "t_01", own: "t_01"), "a grant planque signs in again on its account")
        var none = fresh
        none.freshMoves = []
        XCTAssertNil(AppModel.freshAskFrame(none, moves: none.freshMoves, ask: asked, tenant: "t_01", own: "t_01"), "no list read")
        XCTAssertNil(AppModel.freshAskFrame(fresh, moves: nil, ask: asked, tenant: "t_01", own: "t_01"), "the grant read alone didn't answer")
        XCTAssertNil(AppModel.freshAskFrame(fresh, moves: fresh.freshMoves, ask: asked, tenant: "t_02", own: "t_01"), "another account's grant")
        var unmatchedFresh = fresh
        unmatchedFresh.digestMatches = false
        XCTAssertNil(AppModel.freshAskFrame(unmatchedFresh, moves: fresh.freshMoves, ask: asked, tenant: "t_01", own: "t_01"), "planque's digest doesn't match")

        // The asked approve names the ask (`Kiff-Ask`) and sends exactly the JCS bytes the ask carries.
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/approve"] = (200, #"{"status":"approved","sign_in_url":"https://access.stripe.com/authorize?x=1","expires_at":"2026-10-17T10:15:00.5Z"}"#)
        StubProtocol.sent = []
        _ = try await planque.approveAsked(grant, ask: "ask_1")
        let sentApprove = try XCTUnwrap(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/approve").last)
        XCTAssertEqual(sentApprove.value(forHTTPHeaderField: Asks.header), "ask_1", "the ask is named")
        XCTAssertEqual(sentApprove.httpBody, Data(#"{"digest":"\#(Self.digest)"}"#.utf8), "the ask's own bytes")
    }

    /// A grant that uses the owner's own Chrome is never drawn from an ask: its approve carries this phone's signature over its
    /// sites, which an ask never carries, so it's approved on the phone's own card (Decline only here), as Android's.
    func testAnOwnChromeGrantIsNeverAsked() async throws {
        let (_, planque, _) = clients()
        planque.tenant = "t_01"
        planque.signer = { _ in "sig" }
        planque.deviceID = "dev_phone01"
        // The same request with the owner's own Chrome, its digest planque's: only the Chrome keeps it from the ask.
        let request = Self.request.replacingOccurrences(of: #"{"v":"planque.grant.v1","#,
                                                        with: #"{"browser":{"driver":"extension","chrome":"chr_1","sites":["shop.example"]},"v":"planque.grant.v1","#)
        XCTAssertNotEqual(request, Self.request)
        let digest = SHA256.hash(data: try JCS.canonical(Data(request.utf8))).map { String(format: "%02x", $0) }.joined()
        let json = #"{"id":"g_01","status":"pending","text":"t","digest":"\#(digest)","request":\#(request),"vendor":"Stripe","events":[]}"#
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(json)]}"#)
        let read = try await planque.grants()
        let grant = try XCTUnwrap(read.first)
        XCTAssertTrue(grant.digestMatches, "the digest is planque's")
        XCTAssertEqual(grant.request.browser?.driver, "extension")
        XCTAssertThrowsError(try PlanqueClient.askedApproveBody(grant), "the owner's own Chrome is never asked")
        let mine = Ask(id: "a", method: "POST", url: "https://planque.kiff.dev/v1/accounts/t_01/grants/g_01/approve",
                       body: #"{"digest":"\#(digest)"}"#,
                       bodySha256: SHA256.hash(data: Data(#"{"digest":"\#(digest)"}"#.utf8)).map { String(format: "%02x", $0) }.joined())
        XCTAssertNil(AppModel.grantAskFrame(grant, ask: mine, tenant: "t_01", own: "t_01"), "Decline only")
    }

    /// A grant with a profile is asked by the profile's own hash alone, and the phone signs its own full approve: KIFF's
    /// words for the profile, as its own approval card reads them, with the same grant digest and profile hash.
    func testAProfiledGrantIsAskedByItsProfileHashAndApprovedWithThePhonesOwnWords() async throws {
        let (_, planque, _) = clients()
        planque.tenant = "t_01"
        planque.signer = { _ in "sig" }
        planque.deviceID = "dev_phone01"
        let (json, digest, wordsJSON) = try profiledGrant(status: "pending")
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(json)]}"#)
        let read = try await planque.grants()
        let grant = try XCTUnwrap(read.first)
        let profile = try XCTUnwrap(grant.profile)
        let hash = try ProfileWords.digest(profile)
        let asked = #"{"digest":"\#(digest)","kiff_profile":{"profile_sha256":"\#(hash)"}}"#
        XCTAssertEqual(String(decoding: try PlanqueClient.askedApproveBody(grant), as: UTF8.self), asked, "the profile's hash alone")
        XCTAssertTrue(Asks.grantApproveAskable(asked), "KIFF's shape for it")
        let mine = Ask(id: "a", method: "POST", url: "https://planque.kiff.dev/v1/accounts/t_01/grants/g_01/approve", body: asked,
                       bodySha256: SHA256.hash(data: Data(asked.utf8)).map { String(format: "%02x", $0) }.joined())
        XCTAssertEqual(AppModel.grantAskFrame(grant, ask: mine, tenant: "t_01", own: "t_01")?.id, "g_01", "drawn")

        // Approved with the phone's own words: the full body, in JCS bytes, naming the ask.
        let words = try ProfileWords.checked(Data(wordsJSON.utf8), profile: profile)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/approve"] = (200, #"{"status":"approved","sign_in_url":"https://access.stripe.com/authorize?x=1","expires_at":"2026-10-17T10:15:00Z"}"#)
        StubProtocol.sent = []
        _ = try await planque.approveAsked(grant, ask: "ask_2", words: words)
        let sentApprove = try XCTUnwrap(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/approve").last)
        XCTAssertEqual(sentApprove.value(forHTTPHeaderField: Asks.header), "ask_2")
        let full = #"{"digest":"\#(digest)","kiff_profile":{"profile_sha256":"\#(hash)","words_sha256":"\#(words.wordsSHA256)"}}"#
        XCTAssertEqual(sentApprove.httpBody.map { String(decoding: $0, as: UTF8.self) }, full, "the phone's own approve, with its words")
        // Without its words, nothing is sent.
        do {
            _ = try await planque.approveAsked(grant, ask: "ask_2")
            XCTFail("a profile approved without KIFF's words")
        } catch {}
        // A computer's ask for a new sign-in on it: the same full body with the list's hash, to connect-fresh, naming the ask.
        let listHash = String(repeating: "e", count: 64)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/connect-fresh"] = (200, #"{"status":"connected"}"#)
        StubProtocol.sent = []
        _ = try await planque.approveAsked(grant, ask: "ask_3", words: words, withSHA256: listHash)
        let sentFresh = try XCTUnwrap(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/connect-fresh").last)
        XCTAssertEqual(sentFresh.value(forHTTPHeaderField: Asks.header), "ask_3")
        XCTAssertEqual(sentFresh.httpBody.map { String(decoding: $0, as: UTF8.self) },
                       #"{"digest":"\#(digest)","kiff_profile":{"profile_sha256":"\#(hash)","words_sha256":"\#(words.wordsSHA256)"},"with_sha256":"\#(listHash)"}"#,
                       "the phone's own approve, with its words and the list's hash, in JCS bytes")
        XCTAssertTrue(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/approve").isEmpty, "never an approve for it")
    }

    /// One grant this app can't read leaves only itself out, and a request that only reads what a vendor offers (no
    /// tools, no agent, or null) is read: the other grants keep their own positions, so each still matches its own bytes.
    /// Before, one such grant failed the whole read, and every approval card stayed on "Reading…" (the iPad, 18 Dec).
    func testOneUnreadableGrantLeavesOnlyItselfOutAndADiscoveryRequestIsRead() async throws {
        let (_, planque, _) = clients()
        planque.tenant = "t_01"
        planque.signer = { _ in "sig" }
        planque.deviceID = "dev_phone01"
        let unreadable = #"{"id":"g_bad","status":5}"#
        let discovery = #"{"id":"g_03","status":"pending","text":"Connect your account at mcp.stripe.com to see what it offers.","digest":"d","request":{"server":"https://mcp.stripe.com","agent":null,"tools":null},"events":[]}"#
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(unreadable),\#(Self.grantJSONFor("g_01")),\#(discovery)]}"#)
        let read = try await planque.grants()
        XCTAssertEqual(read.map(\.id), ["g_01", "g_03"], "only the unreadable grant is left out")
        XCTAssertEqual(read.map(\.digestMatches), [true, false], "g_01 still meets its own entry, past the one left out")
        XCTAssertEqual(read[1].request.tools, [], "null tools read as none")
        XCTAssertEqual(read[1].request.agent, "", "a null agent reads as none")
    }

    /// A v2 grant matches only with the words and language it was signed over; a v1 grant beside it
    /// still matches as before, so a grant issued before the switch keeps working.
    func testAV2GrantWhoseWordsOrLanguageChangedIsRefused() async throws {
        let (_, planque, _) = clients()
        planque.tenant = "t_01"
        planque.signer = { _ in "sig" }
        planque.deviceID = "dev_phone01"
        func listed(_ v2: String) -> String { #"{"grants":[\#(grantJSON()),\#(v2)]}"# }

        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, listed(Self.v2Grant()))
        let both = try await planque.grants()
        XCTAssertEqual(both.map(\.digestMatches), [true, true], "v1 and v2 side by side")

        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, listed(Self.v2Grant(text: "books pourra lire et payer vos factures sur mcp.qonto.com")))
        let reworded = try await planque.grants()
        XCTAssertEqual(reworded.map(\.digestMatches), [true, false], "one changed word")
        do { _ = try await planque.approve(reworded[1]); XCTFail("approved words that weren't signed") } catch {
            XCTAssertEqual(error as? PlanqueClient.PlanqueError, .digestMismatch)
        }

        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, listed(Self.v2Grant(lang: "en")))
        let relabelled = try await planque.grants()
        XCTAssertEqual(relabelled.map(\.digestMatches), [true, false], "another language code")

        // The digest_v marker with a v1 digest (planque's step 1 never sends that): refused, never guessed.
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, listed(Self.v2Grant(digest: "adcf390e1971e767d02d3ca528a4156047bf6de4648b720f91b75b07bd6050b6")))
        let marked = try await planque.grants()
        XCTAssertEqual(marked.map(\.digestMatches), [true, false])
    }

    /// planque writes the words the person approves in their language: every request says which.
    func testPlanqueIsToldThePersonsLanguages() async throws {
        let (_, planque, _) = clients()
        planque.tenant = "t_01"
        planque.signer = { _ in "sig" }
        planque.deviceID = "dev_phone01"
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[]}"#)
        _ = try await planque.grants()
        let header = try XCTUnwrap(sent("GET", "planque.test", "/v1/accounts/t_01/grants").last?.value(forHTTPHeaderField: "Accept-Language"))
        XCTAssertEqual(header, KIFFClient.acceptLanguage(KIFFClient.screenLanguages))
    }

    func testSignedInCallback() {
        XCTAssertEqual(PlanqueClient.signedIn(from: URL(string: "tafs://planque/signed-in?tenant=t_01&grant=g_01&confirm=c0de")!),
                       PlanqueClient.SignedIn(tenant: "t_01", grant: "g_01", code: "c0de"))
        for bad in ["tafs://planque/signed-in?tenant=t_01&grant=g_01", "tafs://planque/signed-in?tenant=t_01&grant=g_01&confirm=",
                    "tafs://kiff/signed-in?tenant=t_01&grant=g_01&confirm=c", "https://planque/signed-in?tenant=t_01&grant=g_01&confirm=c"] {
            XCTAssertNil(PlanqueClient.signedIn(from: URL(string: bad)!), bad)
        }
    }

    // MARK: The client

    private func grantJSON(_ id: String = "g_01", status: String = "pending", digest: String = PlanqueTests.digest) -> String {
        Self.grantJSONFor(id, status: status, digest: digest)
    }

    /// A grant as planque lists it, over the request whose digest is `PlanqueTests.digest`.
    static func grantJSONFor(_ id: String = "g_01", status: String = "pending", digest: String = PlanqueTests.digest, signedIn: Bool = false, reason: String? = nil, statusWords: String? = nil) -> String {
        #"{"id":"\#(id)","status":"\#(status)",\#(signedIn ? #""signed_in":true,"# : "")\#(reason.map { #""reason":"\#($0)","# } ?? "")\#(statusWords.map { #""status_words":"\#($0)","# } ?? "")"text":"refunds may refund payments at mcp.stripe.com","digest":"\#(digest)","request":\#(Self.request),"audience":"https://planque.kiff.dev/mcp/t_01/\#(id)","vendor":"Stripe","events":[{"at":"2026-10-17T10:00:00.123456789Z","what":"asked by setup-agent"}]}"#
    }

    private func clients() -> (KIFFClient, PlanqueClient, URLSession) {
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let kiff = KIFFClient(baseURL: URL(string: "https://api.test")!, gatewayURL: URL(string: "https://mcp.test")!, token: "kiff_dev_x", session: session)
        return (kiff, PlanqueClient(baseURL: URL(string: "https://planque.test")!, session: session), session)
    }

    private func body(_ request: URLRequest?) -> [String: Any] {
        guard let data = request?.httpBody, let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return [:] }
        return json
    }

    private func sent(_ method: String, _ host: String, _ path: String) -> [URLRequest] {
        StubProtocol.sent.filter { $0.httpMethod == method && $0.url?.host == host && $0.url?.path == path }
    }

    func testEveryCallIsSignedAndTheDigestIsChecked() async throws {
        let (_, planque, _) = clients()
        planque.tenant = "t_01"
        do { _ = try await planque.grants(); XCTFail("read without a signer") } catch {
            XCTAssertEqual(error as? PlanqueClient.PlanqueError, .notSigning)
        }
        var signed: [String] = []
        planque.signer = { signed.append(String(decoding: $0, as: UTF8.self)); return "sig" }
        planque.deviceID = "dev_phone01"
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grantJSON()),\#(grantJSON("g_02", digest: String(repeating: "0", count: 64)))]}"#)

        let grants = try await planque.grants()
        XCTAssertEqual(grants.map(\.digestMatches), [true, false])
        XCTAssertEqual(grants[0].vendor, "Stripe")
        XCTAssertEqual(grants[0].request.tools.map(\.action), ["refund_payment", "list_payments"])
        XCTAssertEqual(grants[0].events.first?.what, "asked by setup-agent")
        let header = try XCTUnwrap(StubProtocol.sent.last?.value(forHTTPHeaderField: "Planque-Device-Signature"))
        XCTAssertTrue(header.hasPrefix("t=") && header.hasSuffix(",v1=sig,d=dev_phone01"), header)
        XCTAssertTrue(signed.last?.hasPrefix("planque.request.v1\nhttps://planque.test\nt_01\nGET\n/v1/accounts/t_01/grants\n") ?? false)

        StubProtocol.sent = []
        do { _ = try await planque.approve(grants[1]); XCTFail("approved a grant whose digest doesn't match") } catch {
            XCTAssertEqual(error as? PlanqueClient.PlanqueError, .digestMismatch)
        }
        XCTAssertTrue(StubProtocol.sent.isEmpty, "nothing is sent for it")

        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/approve"] = (200, #"{"status":"approved","sign_in_url":"https://access.stripe.com/authorize?x=1","expires_at":"2026-10-17T10:15:00.5Z"}"#)
        let approved = try await planque.approve(grants[0])
        XCTAssertEqual(approved.signInURL?.host, "access.stripe.com")
        XCTAssertEqual(body(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/approve").last)["digest"] as? String, Self.digest)

        // Tools set on a held sign-in (contract 5): planque connects at once, with no link.
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/approve"] = (200, grantJSON(status: "connected"))
        let connected = try await planque.approve(grants[0])
        XCTAssertEqual(connected.status, "connected")
        XCTAssertNil(connected.signInURL)
    }

    /// A held sign-in's end, as Go writes it (nanoseconds), reads as a date; without one, none.
    func testHeldUntilReadsGoTime() throws {
        let held = #"{"id":"g_01","status":"listed","signed_in":true,"held_until":"2026-10-18T17:05:00.123456789Z","text":"t","digest":"d","request":{"server":"https://mcp.stripe.com","agent":"refunds","tools":[]},"events":[]}"#
        let grant = try KIFFClient.decoder.decode(PlanqueClient.Grant.self, from: Data(held.utf8))
        XCTAssertTrue(grant.holdsSignIn)
        XCTAssertEqual(grant.heldUntilDate, ISO8601DateFormatter().date(from: "2026-10-18T17:05:00Z"))
        let plain = try KIFFClient.decoder.decode(PlanqueClient.Grant.self, from: Data(PlanqueTests.grantJSONFor(status: "pending").utf8))
        XCTAssertNil(plain.heldUntilDate)
        XCTAssertFalse(plain.holdsSignIn)
    }

    /// The approval names tools in words; their exact terms come apart, for Details
    /// (kiff/planque#37, kiff/tafs#138 items 52, 53). An older planque sends neither.
    func testAGrantsToolsReadByTitleAndItsTermsComeApart() throws {
        let json = #"{"id":"g_01","status":"pending","text":"The taf may:\n• Refund a payment: moves money (amount)","terms":["bxkwf7vi_refund_payment (stripe_api_write with stripe_api_operation_id = \"PostRefunds\")"],"digest":"d","request":{"server":"https://mcp.stripe.com","agent":"refunds","tools":[{"tool":"stripe_api_write","name":"bxkwf7vi_refund_payment","title":"Refund a payment"},{"tool":"list_charges"}]},"events":[]}"#
        let grant = try KIFFClient.decoder.decode(PlanqueClient.Grant.self, from: Data(json.utf8))
        XCTAssertEqual(grant.terms, [#"bxkwf7vi_refund_payment (stripe_api_write with stripe_api_operation_id = "PostRefunds")"#])
        XCTAssertEqual(grant.request.tools.map(\.words), ["Refund a payment", "list charges"], "the title, else the action in words")
        let plain = try KIFFClient.decoder.decode(PlanqueClient.Grant.self, from: Data(PlanqueTests.grantJSONFor().utf8))
        XCTAssertNil(plain.terms)
    }

    func testEnrolConfirmAndDisconnectBodies() async throws {
        let (_, planque, _) = clients()
        planque.tenant = "t_01"
        planque.signer = { _ in "sig" }
        planque.deviceID = "dev_phone01"
        StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = (201, #"{"tenant":"t_01","device":"ab12 cd34 ef56 7890"}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/confirm"] = (200, grantJSON(status: "connected"))
        StubProtocol.responses["DELETE /v1/accounts/t_01/grants/g_01"] = (200, grantJSON(status: "disconnected"))

        _ = try await planque.enrol(deviceKey: Data([0x30, 0x59, 0x01]), connectorKey: "kiff_live_connector")
        XCTAssertEqual(body(StubProtocol.sent.last) as? [String: String], ["device_key": "MFkB", "connector_key": "kiff_live_connector"])
        let connected = try await planque.confirm(grantID: "g_01", code: "c0de")
        XCTAssertTrue(connected.connected)
        XCTAssertEqual(body(StubProtocol.sent.last) as? [String: String], ["confirm": "c0de"])
        let gone = try await planque.disconnect(grantID: "g_01")
        XCTAssertEqual(gone.status, "disconnected")
        XCTAssertNil(StubProtocol.sent.last?.httpBody)
        XCTAssertEqual(StubProtocol.sent.filter { $0.value(forHTTPHeaderField: "Planque-Device-Signature") == nil }.count, 0)
    }

    /// Moving a connection to another Chrome is one signed PUT with the new Chrome and the phone's signature over its sites for it.
    func testSwitchingAChromeIsOneSignedPutWithTheSitesSignature() async throws {
        let (_, planque, _) = clients()
        planque.tenant = "t_01"
        planque.signer = { _ in "sig" }
        planque.deviceID = "dev_phone01"
        StubProtocol.responses["PUT /v1/accounts/t_01/grants/g_01/chrome"] = (200, grantJSON(status: "connected"))
        try await planque.switchChrome(grant: "g_01", to: "chr_b", sitesSignature: "c2ln")
        XCTAssertEqual(body(StubProtocol.sent.last) as? [String: String], ["chrome_id": "chr_b", "chrome_sites_sig": "c2ln"])
        XCTAssertEqual(StubProtocol.sent.last?.httpMethod, "PUT")
        XCTAssertNotNil(StubProtocol.sent.last?.value(forHTTPHeaderField: "Planque-Device-Signature"))
    }

    /// Pairing from a code Chrome shows: the Chrome behind it is a signed read that claims nothing, the claim a signed POST
    /// with this phone's key and proof, and a cancel a signed DELETE; a read with no key or proof is refused, never guessed.
    func testAQRPairingReadsClaimsAndCancelsSigned() async throws {
        let (_, planque, _) = clients()
        planque.tenant = "t_01"
        planque.signer = { _ in "sig" }
        planque.deviceID = "dev_phone01"
        StubProtocol.responses["GET /v1/accounts/t_01/chromes/pairings/K7QF29XM/chrome"] =
            (200, #"{"key":"a2V5","proof":"cHJvb2Y","browser":"Chrome 150","os":"macOS 15","kiff_offer":""}"#)
        let read = try await planque.readStartedChrome(lookup: "K7QF29XM")
        XCTAssertEqual(read.key, "a2V5")
        XCTAssertEqual(read.proof, "cHJvb2Y")
        XCTAssertEqual(read.browser, "Chrome 150")
        XCTAssertEqual(StubProtocol.sent.last?.httpMethod, "GET")
        StubProtocol.responses["POST /v1/accounts/t_01/chromes/pairings/K7QF29XM/claim"] =
            (200, #"{"pairing":"pr_1","status":"waiting_for_phone","key":"a2V5","proof":"cHJvb2Y","browser":"Chrome 150","os":"macOS 15"}"#)
        let claimed = try await planque.claimChromePairing(lookup: "K7QF29XM", phoneKey: "cGs", phoneProof: "cHA")
        XCTAssertEqual(claimed.pairing, "pr_1")
        XCTAssertEqual(claimed.state.offer?.key, "a2V5")
        XCTAssertEqual(body(StubProtocol.sent.last) as? [String: String], ["phone_key": "cGs", "phone_proof": "cHA"])
        StubProtocol.responses["DELETE /v1/accounts/t_01/chromes/pairings/pr_1"] = (200, "{}")
        try await planque.cancelChromePairing("pr_1")
        XCTAssertEqual(StubProtocol.sent.last?.httpMethod, "DELETE")
        XCTAssertEqual(StubProtocol.sent.filter { $0.value(forHTTPHeaderField: "Planque-Device-Signature") == nil }.count, 0)
        StubProtocol.responses["GET /v1/accounts/t_01/chromes/pairings/BADBADBA/chrome"] = (200, #"{"browser":"Chrome 150"}"#)
        do {
            _ = try await planque.readStartedChrome(lookup: "BADBADBA")
            XCTFail("a read with no key or proof was taken")
        } catch {}
    }

    /// A device KIFF knows names itself in each signature (kiff/planque#10), and still sends
    /// its key at enrolment for a planque from before that.
    func testADeviceKIFFKnowsSignsWithItsID() async throws {
        let (_, planque, _) = clients()
        planque.tenant = "t_01"
        planque.signer = { _ in "sig" }
        planque.deviceID = "dev_ipad01"
        StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = (201, #"{"tenant":"t_01","device":"dev_ipad01"}"#)
        let enrolled = try await planque.enrol(deviceKey: Data([0x30, 0x59, 0x01]), connectorKey: "kiff_live_connector")
        XCTAssertEqual(enrolled.device, "dev_ipad01")
        let header = try XCTUnwrap(StubProtocol.sent.last?.value(forHTTPHeaderField: "Planque-Device-Signature"))
        XCTAssertTrue(header.hasPrefix("t=") && header.hasSuffix(",v1=sig,d=dev_ipad01"), header)
        XCTAssertEqual(body(StubProtocol.sent.last) as? [String: String], ["device_key": "MFkB", "connector_key": "kiff_live_connector"])
    }

    /// planque takes no signature without the device's KIFF id (kiff/planque#12): the client
    /// reads it right before signing when it isn't known, and sends nothing without it.
    func testASignatureAlwaysNamesTheDevice() async throws {
        let (_, planque, _) = clients()
        planque.tenant = "t_01"
        planque.signer = { _ in "sig" }
        var reads = 0
        planque.deviceLoader = { reads += 1; return "dev_late01" }
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[]}"#)
        _ = try await planque.grants()
        let header = try XCTUnwrap(StubProtocol.sent.last?.value(forHTTPHeaderField: "Planque-Device-Signature"))
        XCTAssertTrue(header.hasSuffix(",d=dev_late01"), header)
        _ = try await planque.grants()
        XCTAssertEqual(reads, 1, "read once, then kept")

        let (_, unknown, _) = clients()
        unknown.tenant = "t_01"
        unknown.signer = { _ in "sig" }
        unknown.deviceLoader = { nil }
        StubProtocol.sent = []
        do {
            _ = try await unknown.grants()
            XCTFail("signed without the device's id")
        } catch let error as PlanqueClient.PlanqueError {
            XCTAssertEqual(error, .noDevice)
        }
        XCTAssertTrue(StubProtocol.sent.isEmpty, "nothing sent")
    }

    /// The vendor and a grant's events are planque's words, shown as they are
    /// (kiff/planque#16, #17): the app makes up no name from a host or an id.
    func testTheVendorAndEventsAreAsPlanqueSaysThem() throws {
        let g = try KIFFClient.decoder.decode(PlanqueClient.Grant.self, from: Data(PlanqueTests.grantJSONFor().utf8))
        XCTAssertEqual(g.vendor, "Stripe")
        XCTAssertEqual(g.events.first?.what, "asked by setup-agent")
    }

    /// Setting up on a second device: the app reads its KIFF device id and signs with it,
    /// so planque asks KIFF instead of refusing a second phone (kiff/planque#10).
    func testTheEnrolmentSignsAsTheKIFFDevice() async throws {
        let signer = FaceIDSigner()
        // The device's own KIFF id is the iPad's from the start: the session's first read of the connections reads it.
        let model = await model(signer: signer, vendor: StubVendor(),
                                devices: #"{"devices":[{"id":"dev_iphone01","this_device":false},{"id":"dev_ipad01","this_device":true}]}"#)
        StubProtocol.responses["POST /v1/keys"] = (201, #"{"id":"key_c","plaintext":"kiff_live_connector","roles":["connector"]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = (201, #"{"tenant":"t_01","device":"dev_ipad01","kept":true}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[]}"#)

        let ready = await start(model)
        XCTAssertTrue(ready, model.lastError ?? "")
        for path in ["/v1/accounts/t_01/enrolment", "/v1/accounts/t_01/grants"] {
            let method = path.hasSuffix("enrolment") ? "POST" : "GET"
            let header = try XCTUnwrap(sent(method, "planque.test", path).last?.value(forHTTPHeaderField: "Planque-Device-Signature"))
            XCTAssertTrue(header.hasSuffix(",d=dev_ipad01"), "\(path): \(header)")
        }
        XCTAssertEqual(sent("GET", "api.test", "/v1/me/devices").count, 1, "read once")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Planque's enrolment as the app makes it: inside Coach's setup start (`startSetup`), or at a vendor's sign-in on a
    /// phone not yet set up for the account (`connect`).
    /// Setup itself reads as new and starts from a no-tools draft, so a test's enrolment answers are what decide.
    private func start(_ model: AppModel) async -> Bool {
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":null}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts"] = (201, #"{"id":"drf_s","agent_id":"setup","status":"confirmed","version":"v1","claim_secret":"kiff_claim_x","no_tools":true,"cards":[]}"#)
        StubProtocol.responses["POST /v1/setup"] = (200, #"{"setup":\#(SetupTests.setupJSON)}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[]}"#)
        // Ready whatever runs the tests, as SetupTests: a Mac with no Touch ID isn't, and the signer here is a stub.
        model.readApprovalReadiness = { .ready }; model.checkApprovalReadiness()
        return await model.startSetup()
    }

    // MARK: Connecting a taf's tools

    /// `devices`: KIFF's list of the account's devices, read as the session starts (connections are read then, on a device
    /// not set up too, so the device id is read then).
    private func model(signer: FaceIDSigner, vendor: StubVendor,
                       devices: String = #"{"devices":[{"id":"dev_phone01","this_device":true}]}"#) async -> AppModel {
        let (kiff, planque, session) = clients()
        Keychain.delete(AppModel.planqueAccount)
        let cloud = TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: session)
        let model = AppModel(signer: signer, kiff: kiff, cloud: cloud, planque: planque, vendorSignIn: vendor)
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        StubProtocol.responses["GET /v1/me/devices"] = (200, devices)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        return model
    }

    /// Coach talks first and enrols nothing, so a vendor's sign-in can be the account's first step on this phone (or come
    /// after it last enrolled for another account). Connect apps has no other way in before a taf exists, so the sign-in
    /// sets the phone up itself, behind a Face ID, and goes on: never "start from Connected apps first", for any vendor.
    func testAVendorSignInOnAPhoneNotSetUpForTheAccountSetsItUpAndGoesOn() async throws {
        // A fresh account on this phone (nothing kept), and a phone set up for another account.
        for kept in [nil, "t_other"] as [String?] {
            let signer = FaceIDSigner()
            let model = await model(signer: signer, vendor: StubVendor())
            model.readApprovalReadiness = { .ready }; model.checkApprovalReadiness()
            if let kept { Keychain.save(kept, for: AppModel.planqueAccount) }
            XCTAssertFalse(model.planqueReady)
            StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = (200, #"{"tenant":"t_01","device":"ab12","kept":true}"#)
            StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[]}"#)
            StubProtocol.sent = []

            _ = await model.connect(grantID: "g_stripe", shown: nil)
            let order = StubProtocol.sent.compactMap { r -> String? in
                guard r.url?.host == "planque.test", let p = r.url?.path else { return nil }
                return p.hasSuffix("/enrolment") ? "enrolment" : p.hasSuffix("/grants") ? "grants" : nil
            }
            // planque refuses a grants read from an account with no enrolment (403), so the set-up comes first.
            XCTAssertEqual(order.first, "enrolment", "\(kept ?? "fresh"): set up before planque is read")
            XCTAssertEqual(order.filter { $0 == "enrolment" }.count, 1)
            XCTAssertTrue(order.contains("grants"), "\(kept ?? "fresh"): the sign-in goes on to read its grant")
            XCTAssertTrue(model.planqueReady)
            XCTAssertNotEqual(model.lastError, Words.Connect.startConnectedToolsFirst(device: "\(ThisDevice.kind)"))
            // Behind the person's Face ID: the set-up's own prompt, Coach's tools' (a grant: Face ID or Touch ID only),
            // came first; the enrolment's requests are signed quietly after it.
            XCTAssertEqual(signer.prompts.first, "tafs.setup.v1|t_01", "\(kept ?? "fresh"): asked before any set-up")
            XCTAssertEqual(signer.granting.first, "tafs.setup.v1|t_01")
            XCTAssertFalse(signer.quiet.isEmpty, "the enrolment signed after the prompt")
            Keychain.delete(AppModel.planqueAccount)
        }
    }

    /// Declining the set-up's Face ID stops quietly, as any declined step does: nothing is sent to planque, and the
    /// person is never sent to Connect apps (the loop this ends).
    func testDecliningTheSetUpAtASignInStopsQuietly() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer, vendor: StubVendor())
        model.readApprovalReadiness = { .ready }; model.checkApprovalReadiness()
        signer.refuse = true
        StubProtocol.sent = []
        let grant = await model.connect(grantID: "g_stripe", shown: nil)
        XCTAssertNil(grant)
        XCTAssertTrue(StubProtocol.sent.filter { $0.url?.host == "planque.test" }.isEmpty, "nothing sent to planque")
        XCTAssertNil(model.lastError, "no error line, never \"start from Connected apps first\": a decline is quiet")
        XCTAssertFalse(model.planqueReady)
    }

    /// planque's enrolled connector key still stands (another device enrolled it): asked first with no
    /// key, planque answers `kept`, and no connector key is minted, so none is left live in KIFF.
    func testAKeptEnrolmentMintsNoConnectorKey() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer, vendor: StubVendor())
        StubProtocol.responses["POST /v1/keys"] = (201, #"{"id":"key_c","plaintext":"kiff_live_connector","roles":["connector"]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = (200, #"{"tenant":"t_01","device":"ab12","kept":true}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[]}"#)

        let ready = await start(model)
        XCTAssertTrue(ready, model.lastError ?? "")
        XCTAssertTrue(model.planqueReady)
        XCTAssertTrue(sent("POST", "api.test", "/v1/keys").isEmpty, "nothing minted")
        let enrolments = sent("POST", "planque.test", "/v1/accounts/t_01/enrolment")
        XCTAssertEqual(enrolments.count, 1)
        XCTAssertNil(body(enrolments.first)["connector_key"])
        XCTAssertNotNil(enrolments.first?.value(forHTTPHeaderField: "Planque-Device-Signature"), "signed, as every enrolment")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A 2xx that doesn't say `kept` mints nothing, and isn't taken as set up: it stops and says so, and the next
    /// Start asks again (as Windows and the Mac). Only `409 needs_key` mints (the rule since 17:20).
    func testATwoHundredWithoutKeptMintsNothing() async throws {
        for answer in [(201, #"{"tenant":"t_01","device":"ab12"}"#), (200, #"{"tenant":"t_01","device":"ab12","kept":false}"#)] {
            let signer = FaceIDSigner()
            let model = await model(signer: signer, vendor: StubVendor())
            StubProtocol.responses["POST /v1/keys"] = (201, #"{"id":"key_c","plaintext":"kiff_live_connector","roles":["connector"]}"#)
            StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = answer
            StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[]}"#)

            let ready = await start(model)
            XCTAssertFalse(ready, answer.1)
            XCTAssertFalse(model.planqueReady, answer.1)
            XCTAssertEqual(model.lastError, Words.Coach.connectingFailed, answer.1)
            XCTAssertTrue(sent("POST", "api.test", "/v1/keys").isEmpty, "\(answer.1): nothing minted")
            XCTAssertEqual(sent("POST", "planque.test", "/v1/accounts/t_01/enrolment").count, 1, answer.1)
            Keychain.delete(AppModel.planqueAccount)
        }
    }

    /// No standing key (`409 needs_key`): a key is minted once and handed over, under the one Face ID.
    func testWithNoStandingKeyOneIsMintedAndHandedOver() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer, vendor: StubVendor())
        let route = "POST /v1/accounts/t_01/enrolment"
        StubProtocol.responses["POST /v1/keys"] = (201, #"{"id":"key_c","plaintext":"kiff_live_connector","roles":["connector"]}"#)
        StubProtocol.responses[route] = (409, #"{"error":"no connector key stands for this account","code":"needs_key"}"#)
        StubProtocol.thenRespond[route] = [route: (201, #"{"tenant":"t_01","device":"ab12"}"#)]
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[]}"#)

        let ready = await start(model)
        XCTAssertTrue(ready, model.lastError ?? "")
        XCTAssertEqual(sent("POST", "api.test", "/v1/keys").count, 1)
        let enrolments = sent("POST", "planque.test", "/v1/accounts/t_01/enrolment")
        XCTAssertEqual(enrolments.map { body($0)["connector_key"] as? String }, [nil, "kiff_live_connector"])
        XCTAssertEqual(signer.prompts, ["tafs.setup.v1|t_01"], "under the one Face ID")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Only planque saying it needs a key (`needs_key`) mints one. Planque not
    /// reached, or a 5xx, mints nothing: a second enrolment would likely fail too and leave a key live in KIFF
    /// that no device can revoke. It says why, and the next Start asks again.
    func testPlanqueNotReachedOrFailingMintsNoConnectorKey() async throws {
        for failure in ["not reached", "503", "replayed", "400"] {
            let signer = FaceIDSigner()
            let model = await model(signer: signer, vendor: StubVendor())
            let route = "POST /v1/accounts/t_01/enrolment"
            StubProtocol.responses["POST /v1/keys"] = (201, #"{"id":"key_c","plaintext":"kiff_live_connector","roles":["connector"]}"#)
            if failure == "503" {
                StubProtocol.responses[route] = (503, #"{"error":"unavailable"}"#)
            } else if failure == "400" {
                // planque's 400 is a body it couldn't read: our own, so a second enrolment would fail the same way.
                StubProtocol.responses[route] = (400, #"{"error":"bad request"}"#)
            } else if failure == "replayed" {
                // Today's planque names each of its 409s: only a code-less one, an older planque's, is another device.
                StubProtocol.responses[route] = (409, #"{"error":"this signature was already used","code":"signature_replayed"}"#)
            } else {
                StubProtocol.dropped[route] = [.notConnectedToInternet]
            }
            defer { StubProtocol.dropped = [:] }

            let ready = await start(model)
            XCTAssertFalse(ready, failure)
            XCTAssertFalse(model.planqueReady, failure)
            XCTAssertTrue(sent("POST", "api.test", "/v1/keys").isEmpty, "\(failure): nothing minted")
            XCTAssertNotNil(model.lastError, "\(failure): it says why")
            XCTAssertNotEqual(model.lastError, Words.Coach.connectOtherDevice, "\(failure): never \"another device\"")
            Keychain.delete(AppModel.planqueAccount)
        }
    }

    /// An older planque's 409 with no code is another device's enrolment: it says so, and mints nothing.
    func testACodelessConflictIsAnotherDevice() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer, vendor: StubVendor())
        StubProtocol.responses["POST /v1/keys"] = (201, #"{"id":"key_c","plaintext":"kiff_live_connector","roles":["connector"]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = (409, #"{"error":"another phone is enrolled"}"#)
        let ready = await start(model)
        XCTAssertFalse(ready)
        XCTAssertEqual(model.lastError, Words.Coach.connectOtherDevice)
        XCTAssertTrue(sent("POST", "api.test", "/v1/keys").isEmpty)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Planque is set up once, under Coach's start's one Face ID: planque gets the phone's key and, as it needs one
    /// (`needs_key`), a connector key minted with a signed setup call.
    func testPlanqueIsSetUpOnceInCoachsStart() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer, vendor: StubVendor())
        StubProtocol.responses["POST /v1/keys"] = (201, #"{"id":"key_c","plaintext":"kiff_live_connector","roles":["connector"]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = (409, #"{"error":"no connector key stands for this account","code":"needs_key"}"#)
        StubProtocol.thenRespond["POST /v1/accounts/t_01/enrolment"] = ["POST /v1/accounts/t_01/enrolment": (201, #"{"tenant":"t_01","device":"ab12"}"#)]
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[]}"#)
        XCTAssertFalse(model.planqueReady)

        let ready = await start(model)
        XCTAssertTrue(ready, model.lastError ?? "")
        XCTAssertTrue(model.planqueReady)
        XCTAssertEqual(signer.prompts, ["tafs.setup.v1|t_01"])
        let mint = try XCTUnwrap(sent("POST", "api.test", "/v1/keys").first)
        XCTAssertNotNil(mint.value(forHTTPHeaderField: "KIFF-Device-Signature"), "minting is a signed setup call")
        XCTAssertEqual(body(mint)["roles"] as? [String], ["connector"])
        // Asked first with no key; with nothing kept, the minted key goes in the second.
        let enrolments = sent("POST", "planque.test", "/v1/accounts/t_01/enrolment")
        XCTAssertNil(body(enrolments.first)["connector_key"])
        XCTAssertEqual(body(enrolments.last)["connector_key"] as? String, "kiff_live_connector")
        XCTAssertNil(model.kiff.setupSigner)
        XCTAssertNil(model.planque.signer, "nothing signs afterwards")

        StubProtocol.sent = []
        let again = await start(model)
        XCTAssertTrue(again)
        XCTAssertEqual(signer.prompts.count, 1, "no second Face ID")
        XCTAssertTrue(sent("POST", "api.test", "/v1/keys").isEmpty, "no second key")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A computer's ask drawn in another language than this phone's is approved in the words it was drawn in: `connect` reads
    /// the grant by the ask's digest (kiff/planque#1010), never by planque's list, which is in this phone's language and whose
    /// digest isn't the drawn one, so the yes would be refused. Fails when an ask's approval reads the list (plant: the
    /// `ask != nil` branch in `connect` taken out).
    func testAnAsksApprovalReadsItsGrantByTheDrawnDigest() async throws {
        let model = await model(signer: FaceIDSigner(), vendor: StubVendor())
        model.planqueSetUp(for: "t_01")
        var entry = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(Self.grantJSONFor("g_01").utf8)) as? [String: Any])
        entry["digest_v"] = 2
        entry["lang"] = "fr"
        entry["text"] = "Se connecter à Gmail."
        entry["digest"] = "PLACEHOLDER"
        let unsigned = String(decoding: try JSONSerialization.data(withJSONObject: entry), as: UTF8.self)
        let covers = try XCTUnwrap(PlanqueClient.digestCovers(try JCS.parse(Data(unsigned.utf8))))
        let french = SHA256.hash(data: try JCS.canonical(covers)).map { String(format: "%02x", $0) }.joined()
        StubProtocol.responses["GET /v1/accounts/t_01/grants?grant=g_01&digest=\(french)"] =
            (200, #"{"grants":[\#(unsigned.replacingOccurrences(of: "PLACEHOLDER", with: french))]}"#)
        // The list, in this phone's language: another digest than the drawn one.
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(Self.grantJSONFor("g_01"))]}"#)
        StubProtocol.sent = []

        _ = await model.connect(grantID: "g_01", shown: french, ask: Ask(id: "ask_1", body: "{}"))
        let reads = StubProtocol.sent.filter { $0.url?.host == "planque.test" && $0.httpMethod == "GET" && $0.url?.path == "/v1/accounts/t_01/grants" }
        XCTAssertEqual(reads.map { $0.url?.query }, ["grant=g_01&digest=\(french)"], "read by the drawn digest, never the list")
        XCTAssertNotEqual(model.lastError, PlanqueClient.PlanqueError.digestMismatch.errorDescription, "the drawn words are the read ones")

        // Connect apps' own path, with no ask, still reads the list.
        StubProtocol.sent = []
        _ = await model.connect(grantID: "g_01", shown: Self.digest)
        XCTAssertTrue(StubProtocol.sent.contains { $0.url?.path == "/v1/accounts/t_01/grants" && $0.url?.query == nil })
    }

    /// A new sign-in goes only over a list read for that yes, whichever way it came in: `connect` reached for a connection
    /// planque marks to sign in anew, with no list read, sends nothing to planque and asks no Face ID; read with none served,
    /// it goes on with no hash. Fails when the stop in `connect` is taken out.
    func testANewSignInWithNoListReadForItSendsNothing() async throws {
        let signer = FaceIDSigner()
        // The vendor's page isn't this test's: left at once, so nothing past planque's answer is asked.
        let vendor = StubVendor()
        vendor.cancel = true
        let model = await model(signer: signer, vendor: vendor)
        model.planqueSetUp(for: "t_01")
        let fresh = "{" + #""reconnect":"fresh","# + String(Self.grantJSONFor("g_01", status: "needs_reconnect").dropFirst())
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(fresh)]}"#)
        await model.refreshConnections()
        StubProtocol.sent = []
        let none = await model.connect(grantID: "g_01", shown: Self.digest, again: true)
        XCTAssertNil(none)
        XCTAssertFalse(StubProtocol.sent.contains { $0.httpMethod == "POST" && $0.url?.host == "planque.test" }, "nothing sent to planque")
        XCTAssertTrue(signer.prompts.isEmpty, "no Face ID asked")
        XCTAssertEqual(model.lastError, Words.Version.outOfDateCard)

        StubProtocol.sent = []
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/connect-fresh"] = (200, #"{"status":"approved","sign_in_url":"https://access.stripe.com/authorize?x=1"}"#)
        _ = await model.connect(grantID: "g_01", shown: Self.digest, again: true, freshMoves: [])
        let sent = try XCTUnwrap(StubProtocol.sent.first { $0.httpMethod == "POST" && $0.url?.path == "/v1/accounts/t_01/grants/g_01/connect-fresh" })
        XCTAssertNil(body(sent)["with_sha256"], "read with none served: no hash")
    }

    /// A connection planque marks as a new sign-in after its sheet was drawn: the sheet's grant is the live one, so its
    /// freshness reads anew on the next read of the connections, the sheet's read of the list is keyed on it and runs then,
    /// and Approve waits for that list.
    func testASheetDrawnBeforeItsConnectionTurnedFreshReadsItsListThen() async throws {
        let model = await model(signer: FaceIDSigner(), vendor: StubVendor())
        model.planqueSetUp(for: "t_01")
        let plain = Self.grantJSONFor("g_01", status: "needs_reconnect")
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(plain)]}"#)
        await model.refreshConnections()
        XCTAssertEqual(model.grants.first { $0.id == "g_01" }?.reconnectsFresh, false, "drawn as a sign-in again")

        let fresh = "{" + #""reconnect":"fresh","# + String(plain.dropFirst())
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(fresh)]}"#)
        await model.refreshConnections()
        XCTAssertEqual(model.grants.first { $0.id == "g_01" }?.reconnectsFresh, true, "the live grant turns fresh")
        let alone = "{" + #""fresh_moves":[{"id":"g_01","taf":"Refunds"}],"# + String(fresh.dropFirst())
        StubProtocol.responses["GET /v1/accounts/t_01/grants/g_01"] = (200, alone)
        StubProtocol.sent = []
        let moves = await model.freshMoves(of: "g_01")
        XCTAssertEqual(moves, [FreshMove(id: "g_01", taf: "Refunds")])
        XCTAssertTrue(StubProtocol.sent.contains { $0.httpMethod == "GET" && $0.url?.path == "/v1/accounts/t_01/grants/g_01" }, "read from planque then")

        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs")
        let view = try String(contentsOf: root.appendingPathComponent("Views/ConnectAppsView.swift"), encoding: .utf8)
        XCTAssertTrue(view.contains("private var grant: PlanqueClient.Grant? { model.grants.first { $0.id == start.grant } }"), "the live grant")
        XCTAssertTrue(view.contains("private func isFresh(_ grant: PlanqueClient.Grant) -> Bool { start.fresh || grant.reconnectsFresh }"))
        XCTAssertTrue(view.contains(".task(id: isFresh(grant)) {\n            guard isFresh(grant), freshMoves == nil else { return }\n            freshMoves = await model.freshMoves(of: start.grant)"), "read again once it turns fresh")
        XCTAssertTrue(view.contains(".disabled(busy || !ready(grant) || (isFresh(grant) && freshMoves == nil))"), "Approve waits for the list")
    }

    /// A new sign-in planque refuses over a list that moved since it was drawn (`fresh_list_changed`) is marked once, and its
    /// sheet reads the list again before the next Approve; a computer's ask for one is never signed here, and says so.
    func testANewSignInRefusedOverAMovedListIsReadAgainAndAComputersAskForOneCantBeApprovedHere() async throws {
        let vendor = StubVendor()
        vendor.cancel = true
        let model = await model(signer: FaceIDSigner(), vendor: vendor)
        model.planqueSetUp(for: "t_01")
        let fresh = "{" + #""reconnect":"fresh","# + String(Self.grantJSONFor("g_01", status: "needs_reconnect").dropFirst())
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(fresh)]}"#)
        await model.refreshConnections()

        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/connect-fresh"] = (409, #"{"error":"fresh_list_changed"}"#)
        let refused = await model.connect(grantID: "g_01", shown: Self.digest, again: true, freshMoves: [FreshMove(id: "g_01", taf: "Refunds")])
        XCTAssertNil(refused)
        XCTAssertTrue(model.takeFreshListMoved("g_01"), "marked: its sheet reads the list again")
        XCTAssertFalse(model.takeFreshListMoved("g_01"), "said once")

        StubProtocol.responses["GET /v1/accounts/t_01/grants?grant=g_01&digest=\(Self.digest)"] = (200, #"{"grants":[\#(fresh)]}"#)
        StubProtocol.sent = []
        let asked = await model.connect(grantID: "g_01", shown: Self.digest, ask: Ask(id: "ask_1", body: "{}"))
        XCTAssertNil(asked)
        XCTAssertFalse(StubProtocol.sent.contains { $0.httpMethod == "POST" && $0.url?.host == "planque.test" }, "nothing sent to planque")
        XCTAssertEqual(model.lastError, Words.Approval.askCantApproveHere)

        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs")
        let view = try String(contentsOf: root.appendingPathComponent("Views/ConnectAppsView.swift"), encoding: .utf8)
        XCTAssertTrue(view.contains("} else if model.takeFreshListMoved(grant.id) {"), "the sheet asks after a refusal")
        XCTAssertTrue(view.contains("freshMoves = nil\n                    freshRead = false\n                    freshMoves = await model.freshMoves(of: start.grant)"), "and reads the list again, Approve off meanwhile")
    }

    /// One Face ID approves the grant; the vendor's sign-in comes back with planque's code,
    /// and the phone confirms it. A draft named with a grant not yet connected isn't read:
    /// KIFF takes a taf's Cards only once its tools are connected.
    func testConnectOneFaceIDThenSignIn() async throws {
        let signer = FaceIDSigner()
        let vendor = StubVendor()
        let model = await model(signer: signer, vendor: vendor)
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grantJSON())]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/approve"] = (200, #"{"status":"approved","sign_in_url":"https://access.stripe.com/authorize?x=1","expires_at":"2026-10-17T10:15:00Z"}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/confirm"] = (200, grantJSON(status: "connected"))
        vendor.callback = URL(string: "tafs://planque/signed-in?tenant=t_01&grant=g_01&confirm=c0de")
        StubProtocol.sent = []

        let connected = await model.connect(grantID: "g_01", shown: Self.digest, draftID: "d_01")
        XCTAssertEqual(connected?.status, "connected", model.lastError ?? "")
        XCTAssertEqual(signer.prompts, ["tafs.connect.v1|t_01|g_01|\(Self.digest)"], "one Face ID, naming the grant")
        XCTAssertEqual(vendor.opened, [URL(string: "https://access.stripe.com/authorize?x=1")!])

        // planque's requests, in order (KIFF's device read goes to its own host).
        let order = StubProtocol.sent.filter { $0.url?.host == "planque.test" }.map { "\($0.httpMethod ?? "") \($0.url?.path ?? "")" }
        // The list is read again before the confirm, for files picked with this sign-in: Stripe picks none.
        XCTAssertEqual(Array(order.prefix(4)), ["GET /v1/accounts/t_01/grants", "POST /v1/accounts/t_01/grants/g_01/approve",
                                                "GET /v1/accounts/t_01/grants", "POST /v1/accounts/t_01/grants/g_01/confirm"])
        XCTAssertNil(body(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/confirm").first)["picked"], "no files picked, none signed")
        XCTAssertEqual(body(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/confirm").first)["confirm"] as? String, "c0de")
        XCTAssertTrue(sent("GET", "api.test", "/v1/me/agent-drafts/d_01").isEmpty, "no draft before its tools are connected")
        XCTAssertTrue(sent("POST", "api.test", "/v1/me/agent-drafts/d_01/confirm").isEmpty)
        XCTAssertNil(model.kiff.setupSigner)
        XCTAssertNil(model.planque.signer)
        Keychain.delete(AppModel.planqueAccount)
    }

    // MARK: Files the owner picks (Google Sheets, drive.file)

    /// A grant for an app that reaches only picked files, as planque lists it: `status` and the given fields after it.
    private func pickedGrantJSON(status: String, _ fields: String) -> String {
        grantJSON(status: status).replacingOccurrences(of: #""status":"\#(status)","#, with: #""status":"\#(status)",\#(fields),"#)
    }

    /// Picked files are read leniently and drawn with no direction character; an entry with no id is no file, and a
    /// grant with none, such as a Sheets connection approved before picks, offers no change.
    func testPickedFilesReadLenientlyAndDrawWithoutDirectionCharacters() throws {
        let json = pickedGrantJSON(status: "connected", #""picked":[{"id":"sh_1","title":"Budget \u202e2026"},{"title":"no id"},{"id":"sh_2","title":"\u2066\u2069"}],"picking":{"files":[{"id":"sh_3","title":"Leads"},{"x":1}],"by":"2026-12-01T12:00:00Z","change":true}"#)
        let grant = try KIFFClient.decoder.decode(PlanqueClient.Grant.self, from: Data(json.utf8))
        XCTAssertTrue(grant.picksFiles)
        XCTAssertEqual(grant.picked?.map(\.shownTitle), ["Budget 2026", "sh_2"], "no direction character; the id when no title is left; no entry without an id")
        XCTAssertEqual(grant.pickedForChange?.map(\.id), ["sh_3"])
        XCTAssertNil(grant.pickedForSignIn, "a change's files are never signed with a sign-in")
        let plain = try KIFFClient.decoder.decode(PlanqueClient.Grant.self, from: Data(grantJSON(status: "connected").utf8))
        XCTAssertFalse(plain.picksFiles)
        XCTAssertNil(plain.pickedForSignIn)
        let bad = pickedGrantJSON(status: "connected", #""picked":"sh_1","picking":7"#)
        let read = try KIFFClient.decoder.decode(PlanqueClient.Grant.self, from: Data(bad.utf8))
        XCTAssertFalse(read.picksFiles, "a malformed pick never loses the list, and is no file")
        XCTAssertNil(read.pickedForChange)
    }

    /// A Sheets sign-in comes back through planque's picker page: the phone reads the files picked for it, and a Face ID
    /// whose prompt names them signs exactly those with the confirm.
    func testASheetsSignInSignsExactlyTheFilesPicked() async throws {
        let signer = FaceIDSigner()
        let vendor = StubVendor()
        let model = await model(signer: signer, vendor: vendor)
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grantJSON())]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/approve"] = (200, #"{"status":"approved","sign_in_url":"https://accounts.google.com/o/oauth2/v2/auth?x=1","expires_at":"2026-12-01T12:15:00Z"}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/confirm"] = (200, grantJSON(status: "connected"))
        vendor.callback = URL(string: "tafs://planque/signed-in?tenant=t_01&grant=g_01&confirm=c0de")
        // Back from the picker page: planque's list holds the files picked for this sign-in.
        let picking = pickedGrantJSON(status: "signed_in", #""picking":{"files":[{"id":"sh_b","title":"Leads"},{"id":"sh_a","title":"Budget"}],"by":"2026-12-01T12:15:00Z"}"#)
        vendor.meanwhile = { StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(picking)]}"#) }
        var steps: [String] = []
        let watch = model.$connectStep.sink { if let s = $0 { steps.append(s) } }
        defer { watch.cancel() }
        StubProtocol.sent = []

        let connected = await model.connect(grantID: "g_01", shown: Self.digest)
        XCTAssertEqual(connected?.status, "connected", model.lastError ?? "")
        XCTAssertEqual(signer.prompts.count, 2, "the approval's Face ID, then one naming the files")
        XCTAssertEqual(signer.prompts.last, "tafs.picked.v1|t_01|g_01|sh_b,sh_a")
        XCTAssertTrue(signer.granting.contains("tafs.picked.v1|t_01|g_01|sh_b,sh_a"), "Face ID only: no passcode signs the files")
        XCTAssertEqual(signer.reasons.last, Words.Connect.Picked.sign(app: "Stripe", files: "Leads, Budget"))
        let confirm = body(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/confirm").first)
        XCTAssertEqual(confirm["confirm"] as? String, "c0de")
        XCTAssertEqual(confirm["picked"] as? [String], ["sh_b", "sh_a"], "exactly the files picked, as planque keeps them")
        XCTAssertTrue(steps.contains(Words.Connect.Picked.sign(app: "Stripe", files: "Leads, Budget")), "\(steps)")
        XCTAssertNil(model.planque.signer)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// The Face ID naming the files picked is cancelled: nothing is confirmed, and nothing is connected.
    func testASheetsSignInWhoseFilesAreNotSignedConfirmsNothing() async throws {
        let signer = FaceIDSigner()
        let vendor = StubVendor()
        let model = await model(signer: signer, vendor: vendor)
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grantJSON())]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/approve"] = (200, #"{"status":"approved","sign_in_url":"https://accounts.google.com/o/oauth2/v2/auth?x=1","expires_at":"2026-12-01T12:15:00Z"}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/confirm"] = (200, grantJSON(status: "connected"))
        vendor.callback = URL(string: "tafs://planque/signed-in?tenant=t_01&grant=g_01&confirm=c0de")
        let picking = pickedGrantJSON(status: "signed_in", #""picking":{"files":[{"id":"sh_a","title":"Budget"}],"by":"2026-12-01T12:15:00Z"}"#)
        vendor.meanwhile = {
            StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(picking)]}"#)
            signer.throwing = LAError(.userCancel)
        }
        StubProtocol.sent = []

        let connected = await model.connect(grantID: "g_01", shown: Self.digest)
        XCTAssertNil(connected)
        XCTAssertTrue(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/confirm").isEmpty, "no file signed, nothing confirmed")
        XCTAssertNil(model.planque.signer)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Changing the picked files: one Face ID for planque's picker page, opened only when it's planque's own; once it's
    /// closed, a second Face ID whose prompt names exactly the files picked signs them.
    func testChangingPickedFilesSignsExactlyTheNewPick() async throws {
        let signer = FaceIDSigner()
        let vendor = StubVendor()
        let model = await model(signer: signer, vendor: vendor)
        model.planqueSetUp(for: "t_01")
        let connected = pickedGrantJSON(status: "connected", #""picked":[{"id":"sh_a","title":"Budget"}]"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(connected)]}"#)
        _ = await model.refreshConnections()
        let grant = try XCTUnwrap(model.grants.first)
        XCTAssertTrue(grant.picksFiles)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/picking"] = (200, #"{"pick_url":"https://planque.test/oauth/pick#k=key1","pick_by":"2026-12-01T12:15:00Z"}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/picked"] = (200, connected)
        let picked = pickedGrantJSON(status: "connected", #""picked":[{"id":"sh_a","title":"Budget"}],"picking":{"files":[{"id":"sh_c","title":"Q4 \u202eplan"},{"id":"sh_a","title":"Budget"}],"by":"2026-12-01T12:15:00Z","change":true}"#)
        vendor.cancel = true
        vendor.meanwhile = { StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(picked)]}"#) }
        StubProtocol.sent = []

        let changed = await model.changePicked(grant)
        XCTAssertTrue(changed, model.pickedErrors["g_01"] ?? "")
        XCTAssertEqual(vendor.opened, [URL(string: "https://planque.test/oauth/pick#k=key1")!])
        XCTAssertEqual(signer.prompts, ["tafs.picking.v1|t_01|g_01", "tafs.picked.v1|t_01|g_01|sh_c,sh_a"])
        XCTAssertEqual(signer.granting, signer.prompts, "both prompts take Face ID only")
        XCTAssertEqual(signer.reasons, [Words.Connect.Picked.change, Words.Connect.Picked.sign(app: "Stripe", files: "Q4 plan, Budget")])
        XCTAssertEqual(body(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/picked").first)["picked"] as? [String], ["sh_c", "sh_a"])
        for request in sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/picking") + sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/picked") {
            XCTAssertNotNil(request.value(forHTTPHeaderField: "Planque-Device-Signature"))
        }
        XCTAssertNil(model.planque.signer, "nothing signs afterwards")
        XCTAssertNil(model.changingPicked)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A picker link anywhere but planque's own page is never opened; a page closed with nothing picked signs nothing.
    func testAChangeOpensOnlyPlanquesPageAndSignsNothingUnpicked() async throws {
        let signer = FaceIDSigner()
        let vendor = StubVendor()
        let model = await model(signer: signer, vendor: vendor)
        model.planqueSetUp(for: "t_01")
        let connected = pickedGrantJSON(status: "connected", #""picked":[{"id":"sh_a","title":"Budget"}]"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(connected)]}"#)
        _ = await model.refreshConnections()
        let grant = try XCTUnwrap(model.grants.first)
        vendor.cancel = true
        for elsewhere in ["https://evil.test/oauth/pick#k=key1", "https://planque.test/oauth/other#k=key1", "https://planque.test/oauth/pick?next=x#k=key1", "http://planque.test/oauth/pick#k=key1"] {
            StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/picking"] = (200, #"{"pick_url":"\#(elsewhere)"}"#)
            let changed = await model.changePicked(grant)
            XCTAssertFalse(changed, elsewhere)
            XCTAssertTrue(vendor.opened.isEmpty, elsewhere)
            XCTAssertNotNil(model.pickedErrors["g_01"], elsewhere)
        }
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/picking"] = (200, #"{"pick_url":"https://planque.test/oauth/pick#k=key2"}"#)
        signer.prompts = []
        let changed = await model.changePicked(grant)
        XCTAssertFalse(changed)
        XCTAssertEqual(vendor.opened.count, 1)
        XCTAssertEqual(model.pickedErrors["g_01"], Words.Connect.Picked.nothingPicked)
        XCTAssertEqual(signer.prompts, ["tafs.picking.v1|t_01|g_01"], "no second Face ID with nothing picked")
        XCTAssertTrue(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/picked").isEmpty)
        XCTAssertNil(model.planque.signer)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Coming back from the vendor's page brings the app to the front, which refreshes the
    /// connections. That refresh must not end the Face ID step's signer: the sign-in is still
    /// confirmed (the owner's phone test, kiff/tafs#73: "This step needs your Face ID first").
    func testARefreshWhileSigningInDoesNotEndTheStep() async throws {
        let signer = FaceIDSigner()
        let vendor = StubVendor()
        let model = await model(signer: signer, vendor: vendor)
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grantJSON())]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/approve"] = (200, #"{"status":"approved","sign_in_url":"https://access.stripe.com/authorize?x=1","expires_at":"2026-10-17T10:15:00Z"}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/confirm"] = (200, grantJSON(status: "connected"))
        vendor.callback = URL(string: "tafs://planque/signed-in?tenant=t_01&grant=g_01&confirm=c0de")
        vendor.meanwhile = { await model.refreshConnections() }
        StubProtocol.sent = []

        let connected = await model.connect(grantID: "g_01", shown: Self.digest)
        XCTAssertEqual(connected?.status, "connected", model.lastError ?? "")
        XCTAssertEqual(signer.prompts.count, 1, "still one Face ID")
        XCTAssertFalse(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/confirm").isEmpty, "the sign-in is confirmed")
        XCTAssertNil(model.planque.signer, "nothing signs afterwards")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A sign-in that comes back for another grant, or is closed, connects nothing and
    /// confirms no Cards.
    func testNothingIsConfirmedWithoutThisGrantsCode() async throws {
        for callback in ["tafs://planque/signed-in?tenant=t_01&grant=g_other&confirm=c0de", "tafs://planque/signed-in?tenant=t_02&grant=g_01&confirm=c0de", nil] {
            let signer = FaceIDSigner()
            let vendor = StubVendor()
            let model = await model(signer: signer, vendor: vendor)
            model.planqueSetUp(for: "t_01")
            StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grantJSON())]}"#)
            StubProtocol.responses["GET /v1/me/agent-drafts/d_01"] = (200, #"{"id":"d_01","agent_id":"refunds","status":"draft","version":"v3"}"#)
            StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/approve"] = (200, #"{"status":"approved","sign_in_url":"https://access.stripe.com/a","expires_at":"2026-10-17T10:15:00Z"}"#)
            if let callback { vendor.callback = URL(string: callback) } else { vendor.cancel = true }
            StubProtocol.sent = []

            let connected = await model.connect(grantID: "g_01", shown: Self.digest, draftID: "d_01")
            XCTAssertNil(connected, callback ?? "closed")
            XCTAssertNotNil(model.lastError)
            XCTAssertTrue(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/confirm").isEmpty, callback ?? "closed")
            XCTAssertTrue(sent("POST", "api.test", "/v1/me/agent-drafts/d_01/confirm").isEmpty, callback ?? "closed")
            Keychain.delete(AppModel.planqueAccount)
        }
    }

    /// The owner's Cancel on the vendor's page ends that sign-in at planque too (kiff/planque#604), once, so its link
    /// can't finish later. A sign-in that comes back, even for another grant, sends no cancel. A cancel planque refuses
    /// changes nothing on screen: the step closes as before.
    func testCancellingOnTheVendorsPageEndsTheSignInAtPlanque() async throws {
        for (callback, refused) in [(nil, false), (nil, true), ("tafs://planque/signed-in?tenant=t_01&grant=g_other&confirm=c0de", false)] as [(String?, Bool)] {
            let signer = FaceIDSigner()
            let vendor = StubVendor()
            let model = await model(signer: signer, vendor: vendor)
            model.planqueSetUp(for: "t_01")
            StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grantJSON())]}"#)
            StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/approve"] = (200, #"{"status":"approved","sign_in_url":"https://access.stripe.com/a","expires_at":"2026-10-17T10:15:00Z"}"#)
            StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/sign-in/cancel"] = refused ? (404, #"{"error":"not found"}"#) : (200, grantJSON())
            if let callback { vendor.callback = URL(string: callback) } else { vendor.cancel = true }
            StubProtocol.sent = []

            let connected = await model.connect(grantID: "g_01", shown: Self.digest)
            XCTAssertNil(connected, callback ?? "closed")
            let cancels = sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/sign-in/cancel")
            XCTAssertEqual(cancels.count, callback == nil ? 1 : 0, callback ?? "closed")
            if let cancel = cancels.first {
                XCTAssertEqual(cancel.httpBody.flatMap { String(data: $0, encoding: .utf8) }, "{}")
                // The device key alone, never a window's: a `v1` field and no `w` field. The header's own fields are read,
                // never its text, since a base64 signature can hold "w=" by chance (a comma never).
                let header = try XCTUnwrap(cancel.value(forHTTPHeaderField: "Planque-Device-Signature"))
                let fields = Set(header.split(separator: ",").compactMap { $0.split(separator: "=", maxSplits: 1).first.map(String.init) })
                XCTAssertTrue(fields.contains("v1"), header)
                XCTAssertFalse(fields.contains("w"), header)
                XCTAssertFalse(fields.contains("v2"), header)
            }
            XCTAssertTrue(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/confirm").isEmpty)
            Keychain.delete(AppModel.planqueAccount)
        }
    }

    /// The second approval: the vendor is connected, so one Face ID confirms only the
    /// taf's draft, the version shown; planque isn't asked again.
    func testConnectedGrantConfirmsOnlyTheDraft() async throws {
        let signer = FaceIDSigner()
        let vendor = StubVendor()
        let model = await model(signer: signer, vendor: vendor)
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grantJSON(status: "connected"))]}"#)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_01"] = (200, #"{"id":"d_01","agent_id":"refunds","status":"draft","version":"v3"}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts/d_01/confirm"] = (200, #"{"id":"d_01","agent_id":"refunds","status":"confirmed","version":"v3","card_ids":["m1"]}"#)
        StubProtocol.sent = []

        let done = await model.connect(grantID: "g_01", shown: Self.digest, draftID: "d_01", shownDraft: "v3")
        XCTAssertEqual(done?.status, "connected", model.lastError ?? "")
        XCTAssertEqual(signer.prompts, ["tafs.cards.v1|t_01|d_01|v3"])
        XCTAssertTrue(vendor.opened.isEmpty, "no second vendor sign-in")
        XCTAssertTrue(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/approve").isEmpty)
        let cards = try XCTUnwrap(sent("POST", "api.test", "/v1/me/agent-drafts/d_01/confirm").first)
        XCTAssertEqual(body(cards)["version"] as? String, "v3")
        XCTAssertNotNil(cards.value(forHTTPHeaderField: "KIFF-Device-Signature"))
        XCTAssertNil(model.kiff.setupSigner)

        // Nothing to confirm: nothing asked.
        let again = await self.model(signer: signer, vendor: vendor)
        again.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grantJSON(status: "connected"))]}"#)
        _ = await again.connect(grantID: "g_01", shown: Self.digest)
        XCTAssertEqual(signer.prompts.count, 1)
    }

    /// Already connected, with no Card left to sign: nothing is approved here, and it's said so, never
    /// "signed in". The connection isn't returned as done, so a sign-in card answers Coach "failed: …"
    /// with the line, and Coach asks for what it needs as a new grant (as Android's `nothingToApprove`).
    func testAConnectedGrantWithNothingToSignSaysNothingWasApproved() async {
        let signer = FaceIDSigner()
        let vendor = StubVendor()
        let model = await model(signer: signer, vendor: vendor)
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grantJSON(status: "connected"))]}"#)
        StubProtocol.sent = []

        let done = await model.connect(grantID: "g_01", shown: Self.digest)
        XCTAssertNil(done, "not returned as connected by this approval")
        XCTAssertEqual(model.lastError, AppModel.nothingToApprove("Stripe"))
        XCTAssertTrue(model.lastError?.contains("nothing was approved") ?? false, model.lastError ?? "")
        XCTAssertTrue(signer.prompts.isEmpty, "no Face ID: nothing to sign")
        XCTAssertTrue(vendor.opened.isEmpty)
        XCTAssertTrue(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/approve").isEmpty, "planque isn't asked")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A grant whose digest isn't its request's is never put to Face ID.
    func testMismatchedGrantIsNotPutToFaceID() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer, vendor: StubVendor())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grantJSON(digest: String(repeating: "0", count: 64)))]}"#)
        StubProtocol.sent = []
        let connected = await model.connect(grantID: "g_01", shown: String(repeating: "0", count: 64))
        XCTAssertNil(connected)
        XCTAssertEqual(model.lastError, PlanqueClient.PlanqueError.digestMismatch.errorDescription)
        XCTAssertTrue(signer.prompts.isEmpty)
        XCTAssertTrue(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/approve").isEmpty)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// kiff/tafs#115: Face ID signs exactly what the owner was shown. A grant revised after
    /// the card rendered it (shown A, latest B) isn't signed: B goes on screen, and the owner
    /// approves again. Nothing shown, nothing signed.
    func testOnlyTheGrantShownIsSigned() async throws {
        let signer = FaceIDSigner()
        let vendor = StubVendor()
        let model = await model(signer: signer, vendor: vendor)
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grantJSON())]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/approve"] = (200, #"{"status":"approved","sign_in_url":"https://access.stripe.com/a","expires_at":"2026-10-17T10:15:00Z"}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/confirm"] = (200, grantJSON(status: "connected"))
        vendor.callback = URL(string: "tafs://planque/signed-in?tenant=t_01&grant=g_01&confirm=c0de")
        StubProtocol.sent = []

        let shownA = String(repeating: "a", count: 64)
        let stale = await model.connect(grantID: "g_01", shown: shownA)
        XCTAssertNil(stale)
        XCTAssertTrue(model.shownTermsChanged)
        XCTAssertNotNil(model.lastError)
        XCTAssertTrue(signer.prompts.isEmpty, "no Face ID over terms the owner wasn't shown")
        XCTAssertTrue(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/approve").isEmpty, "nothing approved")
        XCTAssertEqual(model.grants.first(where: { $0.id == "g_01" })?.digest, Self.digest, "the latest terms are on screen now")

        let none = await model.connect(grantID: "g_01", shown: nil)
        XCTAssertNil(none)
        XCTAssertTrue(signer.prompts.isEmpty, "nothing shown, nothing signed")

        let connected = await model.connect(grantID: "g_01", shown: Self.digest)
        XCTAssertEqual(connected?.status, "connected", model.lastError ?? "")
        XCTAssertEqual(signer.prompts, ["tafs.connect.v1|t_01|g_01|\(Self.digest)"], "the terms now shown, approved again")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// The same for a taf's Cards: a draft that changed after it was shown isn't confirmed.
    func testOnlyTheDraftShownIsConfirmed() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer, vendor: StubVendor())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grantJSON(status: "connected"))]}"#)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_01"] = (200, #"{"id":"d_01","agent_id":"refunds","status":"draft","version":"v4"}"#)
        StubProtocol.sent = []

        let stale = await model.connect(grantID: "g_01", shown: Self.digest, draftID: "d_01", shownDraft: "v3")
        XCTAssertNil(stale)
        XCTAssertTrue(model.shownTermsChanged)
        XCTAssertTrue(signer.prompts.isEmpty)
        XCTAssertTrue(sent("POST", "api.test", "/v1/me/agent-drafts/d_01/confirm").isEmpty, "nothing confirmed")
        XCTAssertEqual(model.setupDrafts["d_01"]?.version, "v4", "the latest Cards are on screen now")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Connecting on a phone not set up for the account asks the set-up's own Face ID first (never a dead end that
    /// sends the person to Connect apps); declined, nothing at all is sent.
    func testConnectingOnAPhoneNotSetUpAsksItsSetUpFirst() async {
        let signer = FaceIDSigner()
        let model = await model(signer: signer, vendor: StubVendor())
        model.readApprovalReadiness = { .ready }; model.checkApprovalReadiness()
        signer.refuse = true
        StubProtocol.sent = []
        let connected = await model.connect(grantID: "g_01", shown: Self.digest)
        XCTAssertNil(connected)
        XCTAssertTrue(signer.prompts.isEmpty, "declined: nothing signed")
        XCTAssertTrue(StubProtocol.sent.isEmpty, "declined: nothing sent")
        signer.refuse = false
        _ = await model.connect(grantID: "g_01", shown: Self.digest)
        XCTAssertEqual(signer.prompts.first, "tafs.setup.v1|t_01", "the set-up is asked first")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Refunds asked for g_01; Chargebacks, when listed, draws on its refund tool through its own Card.
    private func sharedModel(withChargebacks: Bool) async throws -> (AppModel, UUID, FaceIDSigner) {
        let signer = FaceIDSigner()
        let model = await model(signer: signer, vendor: StubVendor())
        model.planqueSetUp(for: "t_01")
        model.sessionHasKey = true
        // The approval key signs the removal's DELETE for this account.
        model.kiffTenant = "t_01"
        let chargebacks = #"{"id":"depl_2","name":"Chargebacks","job":"disputes","kiff_agent":"chargebacks","status":"active","next_run":null,"last_run":null,"color":1,"state":"working","waiting":0,"card":{"ids":["chargebacks-card"],"active":true,"expires":null,"tools":[],"rules":[{"action":"refund_payment","label":"Refund a payment","outside":"hold","window":"day"}],"used":{},"usage_unknown":[]}}"#
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([HomeJSON.entry(agent: "refunds", name: "Refunds", cards: ["refunds-card"])] + (withChargebacks ? [chargebacks] : [])))
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[{"id":"depl_1","name":"Refunds","job":"refunds","kiff_agent":"refunds","status":"active"}]}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grantJSON(status: "connected"))]}"#)
        StubProtocol.responses["POST /v1/me/mandates/refunds-card/revoke"] = (200, "{}")
        StubProtocol.responses["DELETE /v1/tafs/depl_1"] = (200, #"{"done":true,"removed":["schedule"],"failed":[]}"#)
        await model.refresh()
        let refunds = try XCTUnwrap(model.tafs.first { $0.name == "Refunds" }?.id)
        return (model, refunds, signer)
    }

    /// Removing a taf leaves its connections to tafs cloud: the phone sends no disconnect of its
    /// own and asks for one confirmation, the removal's, whether another taf uses the
    /// connection or not.
    func testRemovingATafLeavesItsConnectionsToTafsCloud() async throws {
        for shared in [true, false] {
            let (model, refunds, signer) = try await sharedModel(withChargebacks: shared)
            StubProtocol.responses["DELETE /v1/tafs/depl_1"] = (200, #"{"done":true,"removed":["schedule","connections"],"failed":[]}"#)
            let removed = await model.removeTaf(refunds)
            let words = try XCTUnwrap(removed)
            XCTAssertTrue(sent("DELETE", "planque.test", "/v1/accounts/t_01/grants/g_01").isEmpty, "the phone ends no connection itself")
            XCTAssertEqual(signer.prompts.count, 1, "one confirmation, the removal's")
            XCTAssertTrue(words.hasPrefix("Its Cards are revoked in KIFF. Its access to apps is removed."), words)
            XCTAssertFalse(words.contains("Kept"), words)
            Keychain.delete(AppModel.planqueAccount)
        }
    }

    /// Remove for good with Face ID closed, or a face not recognised, says so and changes nothing:
    /// never a button that just comes back. A key that couldn't sign says why.
    func testARemovalNobodyConfirmedSaysSoAndChangesNothing() async throws {
        let (model, refunds, signer) = try await sharedModel(withChargebacks: false)
        StubProtocol.sent = []
        for error: Error in [LAError(.userCancel), LAError(.authenticationFailed)] {
            signer.throwing = error
            let said = await model.removeTaf(refunds)
            XCTAssertEqual(said, "Not removed. Nothing changed.")
            XCTAssertEqual(said, Words.Taf.Remove.notConfirmed)
        }
        signer.throwing = nil
        signer.refuse = true
        let refused = await model.removeTaf(refunds)
        let failed = try XCTUnwrap(refused)
        XCTAssertTrue(failed.hasPrefix("“Remove” didn't go through."), failed)
        XCTAssertTrue(sent("DELETE", "cloud.test", "/v1/tafs/depl_1").isEmpty, "nothing is removed")
        XCTAssertTrue(sent("POST", "api.test", "/v1/me/mandates/refunds-card/revoke").isEmpty, "no Card is revoked")
        XCTAssertNotNil(model.taf(refunds))
        Keychain.delete(AppModel.planqueAccount)
    }

    /// The words say only what tafs cloud did: connections it ended are said once, ones it
    /// couldn't end are named among the steps left, and a removal that says nothing of them
    /// claims nothing.
    func testTheRemovalSaysOfItsConnectionsOnlyWhatTafsCloudDid() async throws {
        func removal(_ json: String) throws -> TafsCloud.Removal {
            try KIFFClient.decoder.decode(TafsCloud.Removal.self, from: Data(json.utf8))
        }
        let ended = try removal(#"{"done":true,"removed":["schedule","connections"],"failed":[]}"#)
        XCTAssertEqual(AppModel.removalCards("Cards.", ended), "Cards. Its access to apps is removed.")
        let silent = try removal(#"{"done":true,"removed":["schedule"],"failed":[]}"#)
        XCTAssertEqual(AppModel.removalCards("Cards.", silent), "Cards.", "not said to be removed when tafs cloud doesn't say so")
        let left = try removal(#"{"done":false,"removed":["schedule"],"failed":["connections"]}"#)
        XCTAssertEqual(AppModel.removalCards("Cards.", left), "Cards.")
        XCTAssertEqual(AppModel.removalStep("connections"), "access to apps", "named in the app's words, never by its id")
        XCTAssertEqual(AppModel.removalStep("key"), "key")

        let (model, refunds, _) = try await sharedModel(withChargebacks: false)
        StubProtocol.responses["DELETE /v1/tafs/depl_1"] = (200, #"{"done":false,"removed":["schedule"],"failed":["connections"]}"#)
        let removed = await model.removeTaf(refunds)
        let words = try XCTUnwrap(removed)
        XCTAssertTrue(words.contains("its access to apps couldn't be removed"), words)
        XCTAssertFalse(words.contains("Its access to apps is removed."), words)
        XCTAssertTrue(sent("DELETE", "planque.test", "/v1/accounts/t_01/grants/g_01").isEmpty)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Disconnecting asks for Face ID, then planque revokes the sign-in.
    func testDisconnectAsksFaceID() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer, vendor: StubVendor())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grantJSON(status: "connected"))]}"#)
        await model.refreshConnections()
        XCTAssertEqual(model.grants.map(\.id), ["g_01"])
        XCTAssertTrue(signer.prompts.isEmpty, "reading asks for nothing")

        signer.refuse = true
        let refused = await model.disconnect(grantID: "g_01")
        XCTAssertFalse(refused)
        XCTAssertTrue(sent("DELETE", "planque.test", "/v1/accounts/t_01/grants/g_01").isEmpty)

        signer.refuse = false
        StubProtocol.responses["DELETE /v1/accounts/t_01/grants/g_01"] = (200, grantJSON(status: "disconnected"))
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grantJSON(status: "disconnected"))]}"#)
        let done = await model.disconnect(grantID: "g_01")
        XCTAssertTrue(done)
        XCTAssertEqual(signer.prompts, ["tafs.disconnect.v1|t_01|g_01"])
        XCTAssertEqual(sent("DELETE", "planque.test", "/v1/accounts/t_01/grants/g_01").count, 1)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A live test (Android 154, the same on iPhone): a removal planque made still showed Connected until the sheet closed.
    /// When planque's answer is lost (an error, a dropped connection), the grants are read again anyway, so the phone shows
    /// what planque has. A removal Face ID refused sends nothing, so nothing is read again.
    func testARemovalWhoseAnswerIsLostReadsTheGrantsAgain() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer, vendor: StubVendor())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grantJSON(status: "connected"))]}"#)
        await model.refreshConnections()
        let reads = sent("GET", "planque.test", "/v1/accounts/t_01/grants").count

        signer.refuse = true
        let refused = await model.disconnect(grantID: "g_01")
        XCTAssertFalse(refused)
        XCTAssertEqual(sent("GET", "planque.test", "/v1/accounts/t_01/grants").count, reads, "Face ID said no: nothing sent, nothing read")

        signer.refuse = false
        StubProtocol.responses["DELETE /v1/accounts/t_01/grants/g_01"] = (502, #"{"error":"bad gateway"}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grantJSON(status: "disconnected"))]}"#)
        let lost = await model.disconnect(grantID: "g_01")
        XCTAssertFalse(lost)
        XCTAssertEqual(sent("DELETE", "planque.test", "/v1/accounts/t_01/grants/g_01").count, 1)
        XCTAssertGreaterThan(sent("GET", "planque.test", "/v1/accounts/t_01/grants").count, reads, "read again after the lost answer")
        XCTAssertEqual(model.grants.first(where: { $0.id == "g_01" })?.status, "disconnected")
        Keychain.delete(AppModel.planqueAccount)
    }

    // MARK: A connection its vendor signed out

    private static func signedOutJSON(_ id: String = "g_01") -> String {
        grantJSONFor(id, status: "needs_reconnect")
            .replacingOccurrences(of: #""status":"needs_reconnect","#, with: #""status":"needs_reconnect","status_words":"Signed out by Stripe · sign in again","#)
    }

    func testASignedOutGrantReadsInPlanquesWords() throws {
        let g = try KIFFClient.decoder.decode(PlanqueClient.Grant.self, from: Data(Self.signedOutJSON().utf8))
        XCTAssertTrue(g.needsReconnect)
        XCTAssertFalse(g.connected)
        XCTAssertEqual(g.signedOutWords, "Signed out by Stripe · sign in again")
        let bare = try KIFFClient.decoder.decode(PlanqueClient.Grant.self, from: Data(Self.grantJSONFor(status: "needs_reconnect").utf8))
        XCTAssertEqual(bare.signedOutWords, "Signed out · sign in again", "the app's plain words until planque sends its own")
    }

    /// A grant its vendor signed out is approved and signed in again, as a new one is: one
    /// Face ID, the vendor's page, then planque's confirmation, on the same grant.
    func testASignedOutGrantSignsInAgain() async throws {
        let signer = FaceIDSigner()
        let vendor = StubVendor()
        let model = await model(signer: signer, vendor: vendor)
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(Self.signedOutJSON())]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/approve"] = (200, #"{"status":"approved","sign_in_url":"https://access.stripe.com/authorize?x=1","expires_at":"2026-10-17T10:15:00Z"}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/confirm"] = (200, grantJSON(status: "connected"))
        vendor.callback = URL(string: "tafs://planque/signed-in?tenant=t_01&grant=g_01&confirm=c0de")

        let connected = await model.connect(grantID: "g_01", shown: Self.digest)
        XCTAssertEqual(connected?.status, "connected", model.lastError ?? "")
        XCTAssertEqual(signer.prompts, ["tafs.connect.v1|t_01|g_01|\(Self.digest)"])
        XCTAssertEqual(vendor.opened.count, 1)
        XCTAssertNil(model.connectStep, "the check is over")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Gap 13: a connection that's still connected signs in again in place: one Face ID, the
    /// vendor's page, then planque's confirmation, on the same grant. Without `again`, a
    /// connected grant is the second approval and nothing goes to planque.
    func testAConnectedGrantSignsInAgainInPlace() async throws {
        let signer = FaceIDSigner()
        let vendor = StubVendor()
        let model = await model(signer: signer, vendor: vendor)
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grantJSON(status: "connected"))]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/approve"] = (200, #"{"status":"connected","sign_in_url":"https://access.stripe.com/authorize?x=1","expires_at":"2026-10-17T10:15:00Z"}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/confirm"] = (200, grantJSON(status: "connected"))
        vendor.callback = URL(string: "tafs://planque/signed-in?tenant=t_01&grant=g_01&confirm=c0de")
        StubProtocol.sent = []

        let connected = await model.connect(grantID: "g_01", shown: Self.digest, again: true)
        XCTAssertEqual(connected?.status, "connected", model.lastError ?? "")
        XCTAssertEqual(signer.prompts, ["tafs.connect.v1|t_01|g_01|\(Self.digest)"])
        XCTAssertEqual(vendor.opened.count, 1)
        XCTAssertEqual(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/confirm").count, 1)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A connected grant with a profile, as planque lists it: KIFF's Stripe vector.
    private func profiledGrant(status: String = "connected") throws -> (json: String, digest: String, words: String) {
        let bundle = Bundle(for: ProfileWordsTests.self)
        let profile = try Data(contentsOf: XCTUnwrap(bundle.url(forResource: "stripe-refunds", withExtension: "json")))
        let words = try Data(contentsOf: XCTUnwrap(bundle.url(forResource: "stripe-refunds.expected", withExtension: "json")))
        let profileJSON = String(decoding: try JCS.canonical(try JCS.parse(profile)), as: UTF8.self)
        let request = #"{"agent":"refunds","grant":"g_01","server":"https://mcp.stripe.com","tenant":"t_01","tools":[],"v":"planque.grant.v1","profile":\#(profileJSON)}"#
        let digest = SHA256.hash(data: try JCS.canonical(Data(request.utf8))).map { String(format: "%02x", $0) }.joined()
        let json = #"{"id":"g_01","status":"\#(status)","text":"t","digest":"\#(digest)","request":\#(request),"vendor":"Stripe","events":[]}"#
        return (json, digest, String(decoding: words, as: UTF8.self))
    }

    /// Android 36's phone round, on iOS too: Sign in again on a connected grant with a profile
    /// refused before Face ID, as nothing had read KIFF's words. It reads them first now, as the
    /// approval card does, and signs them into the approval.
    func testSignInAgainReadsTheProfilesWordsBeforeItApproves() async throws {
        let signer = FaceIDSigner()
        let vendor = StubVendor()
        let model = await model(signer: signer, vendor: vendor)
        model.planqueSetUp(for: "t_01")
        let (grant, digest, words) = try profiledGrant()
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grant)]}"#)
        StubProtocol.responses["POST /v1/profiles/words?v=2"] = (200, words)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/approve"] = (200, #"{"status":"connected","sign_in_url":"https://access.stripe.com/authorize?x=1","expires_at":"2026-10-17T10:15:00Z"}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/confirm"] = (200, grant)
        vendor.callback = URL(string: "tafs://planque/signed-in?tenant=t_01&grant=g_01&confirm=c0de")
        await model.refreshConnections()
        let g = try XCTUnwrap(model.grants.first { $0.id == "g_01" })
        XCTAssertNil(model.shownWords(for: g), "nothing has read KIFF's words yet")
        StubProtocol.sent = []

        let signedIn = await model.reconnect(g.id, shown: g.digest)
        XCTAssertTrue(signedIn, model.lastError ?? "")
        XCTAssertEqual(StubProtocol.sent.filter { $0.url?.path == "/v1/profiles/words" }.count, 1)
        XCTAssertEqual(signer.prompts, ["tafs.connect.v1|t_01|g_01|\(digest)"])
        let approve = body(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/approve").first)
        XCTAssertNotNil(approve["kiff_profile"], "the words read are signed into the approval")
        XCTAssertEqual(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/confirm").count, 1)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Sign in again opens the connection's approval sheet first (docs/connect-apps.md, as Android's tafs#1826): nothing is
    /// signed or sent before Approve. Approve signs only the digest the sheet drew: one older than the request signs nothing
    /// and says it's out of date; the one drawn signs it once, behind one Face ID.
    func testSignInAgainOpensTheSheetFirstAndSignsOnlyWhatItShowed() async throws {
        let signer = FaceIDSigner()
        let vendor = StubVendor()
        let model = await model(signer: signer, vendor: vendor)
        model.planqueSetUp(for: "t_01")
        let (grant, digest, words) = try profiledGrant()
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grant)]}"#)
        StubProtocol.responses["POST /v1/profiles/words?v=2"] = (200, words)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/approve"] = (200, #"{"status":"connected","sign_in_url":"https://access.stripe.com/authorize?x=1","expires_at":"2026-10-17T10:15:00Z"}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/confirm"] = (200, grant)
        vendor.callback = URL(string: "tafs://planque/signed-in?tenant=t_01&grant=g_01&confirm=c0de")
        await model.refreshConnections()
        let g = try XCTUnwrap(model.grants.first { $0.id == "g_01" })
        StubProtocol.sent = []

        // Sign in again: the sheet's start, and nothing else.
        let start = try XCTUnwrap(model.reconnectStart(g))
        XCTAssertEqual(start.grant, "g_01")
        XCTAssertTrue(start.again)
        XCTAssertFalse(start.needsKey)
        XCTAssertTrue(signer.prompts.isEmpty, "no Face ID before Approve")
        XCTAssertTrue(StubProtocol.sent.isEmpty, "nothing read, signed or sent before the sheet")

        // Approve on what an older sheet drew: nothing signed, and the sheet says it's out of date.
        let stale = await model.reconnect("g_01", shown: String(repeating: "0", count: 64), fresh: start.fresh)
        XCTAssertFalse(stale)
        XCTAssertEqual(model.lastError, Words.Version.outOfDateCard)
        XCTAssertTrue(signer.prompts.isEmpty)
        XCTAssertTrue(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/approve").isEmpty)

        // Approve on the digest the sheet drew: signed once, then planque confirms the sign-in.
        let signedIn = await model.reconnect("g_01", shown: digest, fresh: start.fresh)
        XCTAssertTrue(signedIn, model.lastError ?? "")
        XCTAssertEqual(signer.prompts, ["tafs.connect.v1|t_01|g_01|\(digest)"])
        XCTAssertEqual(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/approve").count, 1)
        XCTAssertEqual(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/confirm").count, 1)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// KIFF's words can't be read: Sign in again says why, with no Face ID and nothing approved.
    func testSignInAgainWhoseWordsCantBeReadApprovesNothing() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer, vendor: StubVendor())
        model.planqueSetUp(for: "t_01")
        let (grant, _, _) = try profiledGrant()
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grant)]}"#)
        StubProtocol.responses["POST /v1/profiles/words?v=2"] = (503, #"{"error":"unavailable"}"#)
        await model.refreshConnections()
        let g = try XCTUnwrap(model.grants.first { $0.id == "g_01" })
        StubProtocol.sent = []

        let signedIn = await model.reconnect(g.id, shown: g.digest)
        XCTAssertFalse(signedIn)
        XCTAssertNotNil(model.lastError)
        XCTAssertEqual(model.lastError, model.profileWordsError["g_01"])
        XCTAssertTrue(signer.prompts.isEmpty)
        XCTAssertTrue(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/approve").isEmpty)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Back from the vendor, it's signed in only once planque says connected, never because
    /// the page closed.
    func testASignInPlanqueDoesntConnectIsNotSignedIn() async throws {
        let signer = FaceIDSigner()
        let vendor = StubVendor()
        let model = await model(signer: signer, vendor: vendor)
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(Self.signedOutJSON())]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/approve"] = (200, #"{"status":"approved","sign_in_url":"https://access.stripe.com/authorize?x=1","expires_at":"2026-10-17T10:15:00Z"}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/confirm"] = (200, Self.signedOutJSON())
        vendor.callback = URL(string: "tafs://planque/signed-in?tenant=t_01&grant=g_01&confirm=c0de")

        let connected = await model.connect(grantID: "g_01", shown: Self.digest)
        XCTAssertNil(connected)
        XCTAssertEqual(model.lastError, "The sign-in at Stripe didn't finish, so nothing was connected. Try signing in again.")
        Keychain.delete(AppModel.planqueAccount)
    }
}

/// A signer with a real P-256 key, as the device's: the Chrome pairing's signature is checked with its public key.
@MainActor
final class P256Signer: ApprovalSigning {
    let key = P256.Signing.PrivateKey()
    var prompts: [String] = []
    var publicKeyDER: Data { key.publicKey.derRepresentation }
    func sign(_ message: Data, reason: String) async throws -> String {
        prompts.append(reason)
        return try key.signature(for: message).derRepresentation.base64EncodedString()
    }
    func signConfirmed(_ message: Data) throws -> String { try key.signature(for: message).derRepresentation.base64EncodedString() }
    /// The approval key: the one that pairs a Chrome.
    let approvalKey = P256.Signing.PrivateKey()
    var withApprovalKey = true
    var approvalPublicKeyDER: Data { withApprovalKey ? approvalKey.publicKey.derRepresentation : Data() }
    func signApproval(_ message: Data, reason: String) async throws -> String {
        prompts.append(reason)
        return try approvalKey.signature(for: message).derRepresentation.base64EncodedString()
    }
}

// MARK: Chrome (docs/chrome.md)

extension PlanqueTests {
    private func planqueModel(signer: ApprovalSigning) async -> AppModel {
        let (kiff, planque, session) = clients()
        Keychain.delete(AppModel.planqueAccount)
        let cloud = TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: session)
        let model = AppModel(signer: signer, kiff: kiff, cloud: cloud, planque: planque, vendorSignIn: StubVendor())
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        StubProtocol.responses["GET /v1/me/devices"] = (200, #"{"devices":[{"id":"dev_phone01","this_device":true}]}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = (200, #"{"tenant":"t_01","device":"ab12","kept":true}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[]}"#)
        _ = await start(model)
        return model
    }

    /// Account shows Chrome only once planque offers it: its route's 404 leaves the row out, a list shows it.
    func testChromesShowOnlyOncePlanqueOffersThem() async {
        let model = await planqueModel(signer: FaceIDSigner())
        XCTAssertTrue(model.planqueReady)
        StubProtocol.responses["GET /v1/accounts/t_01/chromes"] = (404, #"{"error":"not found"}"#)
        await model.refreshChromes()
        XCTAssertNil(model.chromes)
        XCTAssertNil(model.chromesError)
        StubProtocol.responses["GET /v1/accounts/t_01/chromes"] = (200, #"{"chromes":[{"chrome_id":"chr_1","name":"Work Mac","browser":"Chrome 131","os":"macOS","version":"0.1.0"}]}"#)
        await model.refreshChromes()
        XCTAssertEqual(model.chromes?.map(\.name), ["Work Mac"])
        XCTAssertFalse(sent("GET", "planque.test", "/v1/accounts/t_01/chromes").isEmpty)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// An offer is shown only when its proof holds under the phone's secret; the confirmation is the phone's proof and
    /// a raw r‖s signature over the pairing's signed bytes, behind one prompt naming the Chrome.
    func testAChromeIsPairedOnlyOnAProvenOfferAndTheConfirmationVerifies() async throws {
        let signer = P256Signer()
        let model = await planqueModel(signer: signer)
        StubProtocol.responses["POST /v1/accounts/t_01/chromes/pairings"] = (201, #"{"pairing":"pr_1","lookup":"K7QF"}"#)
        let maybeOpened = await model.openChromePairing()
        let opened = try XCTUnwrap(maybeOpened)
        XCTAssertEqual(opened.lookup, "K7QF")
        XCTAssertEqual(opened.secret.count, 17)
        XCTAssertFalse(sent("POST", "planque.test", "/v1/accounts/t_01/chromes/pairings").contains { String(decoding: $0.httpBody ?? Data(), as: UTF8.self).contains(opened.secret) }, "the secret never leaves the phone")

        let chromeKey = P256.Signing.PrivateKey().publicKey.derRepresentation
        let key = ChromePairing.base64URL(chromeKey)
        let good = ChromePairing.base64URL(ChromePairing.hmac(opened.secret, ChromePairing.extensionProofLabel, chromeKey))
        let bad = ChromePairing.base64URL(ChromePairing.hmac("AAAAAA", ChromePairing.extensionProofLabel, chromeKey))
        let offer = { (proof: String) in #"{"pairing":"pr_1","status":"waiting_for_phone","key":"\#(key)","key_sha256":"x","proof":"\#(proof)","version":"0.1.0","browser":"Chrome 131","os":"macOS"}"# }

        StubProtocol.responses["GET /v1/accounts/t_01/chromes/pairings/pr_1"] = (200, #"{"pairing":"pr_1","status":"waiting_for_chrome"}"#)
        let waiting = await model.chromePairingStep(opened)
        XCTAssertEqual(waiting, .waiting)
        StubProtocol.responses["GET /v1/accounts/t_01/chromes/pairings/pr_1"] = (200, offer(bad))
        let refused = await model.chromePairingStep(opened)
        XCTAssertEqual(refused, .refused, "another extension used the lookup")
        StubProtocol.responses["GET /v1/accounts/t_01/chromes/pairings/pr_1"] = (200, #"{"pairing":"pr_1","status":"contested"}"#)
        let contested = await model.chromePairingStep(opened)
        XCTAssertEqual(contested, .refused, "planque spent a code two Chromes posted on")
        StubProtocol.responses["GET /v1/accounts/t_01/chromes/pairings/pr_1"] = (200, offer(good))
        guard case .offered(let proven) = await model.chromePairingStep(opened) else { return XCTFail("a proven offer is shown") }
        StubProtocol.responses["GET /v1/accounts/t_01/chromes/pairings/pr_1"] = (404, #"{"error":"no such pairing, or it expired"}"#)
        let expired = await model.chromePairingStep(opened)
        XCTAssertEqual(expired, .expired)

        StubProtocol.responses["POST /v1/accounts/t_01/chromes/pairings/pr_1/confirm"] = (200, #"{"chrome_id":"chr_1","name":"Work Mac"}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/chromes"] = (200, #"{"chromes":[{"chrome_id":"chr_1","name":"Work Mac"}]}"#)
        let paired = await model.confirmChrome(opened, offer: proven, name: " Work Mac ")
        XCTAssertTrue(paired, model.chromesError ?? "")
        XCTAssertEqual(signer.prompts.filter { $0 == Words.Chrome.pairPrompt(name: "Work Mac") }.count, 1, "one prompt, naming the Chrome")
        XCTAssertEqual(signer.prompts.last, Words.Chrome.pairPrompt(name: "Work Mac"))
        let sentBody = body(sent("POST", "planque.test", "/v1/accounts/t_01/chromes/pairings/pr_1/confirm").first)
        let confirmation = ChromePairing.confirmation(secret: opened.secret, chromeKey: chromeKey, name: "Work Mac", phoneKey: signer.approvalPublicKeyDER)
        XCTAssertEqual(sentBody["phone_proof"] as? String, confirmation.phoneProof)
        XCTAssertEqual(sentBody["chrome_key_sha256"] as? String, ChromePairing.chromeKeyHash(chromeKey))
        let raw = try XCTUnwrap(ChromePairing.base64URLDecoded(try XCTUnwrap(sentBody["phone_sig"] as? String)))
        XCTAssertEqual(raw.count, 64)
        XCTAssertTrue(signer.approvalKey.publicKey.isValidSignature(try P256.Signing.ECDSASignature(rawRepresentation: raw),
                                                            for: try ChromePairing.signedBytes(pairing: "pr_1", confirmation)))
        XCTAssertEqual(model.chromes?.map(\.id), ["chr_1"])
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A re-pairing reads the Chromes and the connections again just before it signs, and signs only what the owner was shown
    /// (parity "Phones" 14, as Android's `confirmChrome`): a list that changed meanwhile, a Chrome that went, or a read that failed
    /// signs nothing, sends nothing, and says so. The same list as shown is signed once and carried.
    func testARePairingSignsOnlyWhatTheOwnerWasShownReadAgainJustBefore() async throws {
        let signer = P256Signer()
        let model = await planqueModel(signer: signer)
        StubProtocol.responses["POST /v1/accounts/t_01/chromes/pairings"] = (201, #"{"pairing":"pr_1","lookup":"K7QF"}"#)
        let maybeOpened = await model.openChromePairing()
        let opened = try XCTUnwrap(maybeOpened)
        let chromeKey = P256.Signing.PrivateKey().publicKey.derRepresentation
        let key = ChromePairing.base64URL(chromeKey)
        let proof = ChromePairing.base64URL(ChromePairing.hmac(opened.secret, ChromePairing.extensionProofLabel, chromeKey))
        StubProtocol.responses["GET /v1/accounts/t_01/chromes/pairings/pr_1"] = (200, #"{"pairing":"pr_1","status":"waiting_for_phone","key":"\#(key)","key_sha256":"x","proof":"\#(proof)","version":"0.1.0","browser":"Chrome 131","os":"macOS"}"#)
        guard case .offered(let offer) = await model.chromePairingStep(opened) else { return XCTFail("a proven offer") }

        // The old Chrome holds one connection whose sites this phone signed for it.
        let sitesSig = try ChromePairing.rawSignature(fromDER: signer.approvalKey.signature(
            for: try ChromePairing.sitesBytes(chromeID: "chr_old", grant: "g1", sites: ["wikipedia.org"])).derRepresentation.base64EncodedString())
        let oldChrome = #"{"chrome_id":"chr_old","name":"Old Mac","connections":[{"grant":"g1","name":"Wiki","sites":["wikipedia.org"]}]}"#
        let grants = #"{"grants":[{"id":"g1","status":"connected","text":"","digest":"d","events":[],"chrome_sites_sig":"\#(sitesSig)","request":{"server":"s","agent":"a","tools":[],"browser":{"driver":"extension","chrome":"chr_old","chrome_name":"Old Mac","sites":["wikipedia.org"]}}}]}"#
        StubProtocol.responses["GET /v1/accounts/t_01/chromes"] = (200, #"{"chromes":["# + oldChrome + "]}")
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, grants)
        await model.refreshChromes()
        await model.refreshConnections()
        let old = try XCTUnwrap(model.chromes?.first)
        let shown = ChromeReplace.carried(from: old, in: model.grants, phoneKey: model.approvalPublicKey)
        XCTAssertEqual(shown, [ChromePairing.Carried(grant: "g1", sites: ["wikipedia.org"])])
        StubProtocol.responses["POST /v1/accounts/t_01/chromes/pairings/pr_1/confirm"] = (200, #"{"chrome_id":"chr_new","name":"New Mac"}"#)
        let confirms = { self.sent("POST", "planque.test", "/v1/accounts/t_01/chromes/pairings/pr_1/confirm") }

        // Shown something else (nothing moving): what's live differs, so nothing is signed or sent.
        signer.prompts = []
        var paired = await model.confirmChrome(opened, offer: offer, name: "New Mac", replacing: old, shown: [])
        XCTAssertFalse(paired)
        XCTAssertEqual(model.chromesError, Words.Chrome.replaceChanged)
        XCTAssertTrue(signer.prompts.isEmpty, "no Face ID for a list the owner didn't see")
        XCTAssertTrue(confirms().isEmpty)

        // The old Chrome went meanwhile: nothing is signed against a stale copy.
        StubProtocol.responses["GET /v1/accounts/t_01/chromes"] = (200, #"{"chromes":[]}"#)
        paired = await model.confirmChrome(opened, offer: offer, name: "New Mac", replacing: old, shown: shown)
        XCTAssertFalse(paired)
        XCTAssertEqual(model.chromesError, Words.Chrome.replaceChanged)
        XCTAssertTrue(confirms().isEmpty)

        // The connections couldn't be read: the list isn't known to be live, so nothing is signed.
        StubProtocol.responses["GET /v1/accounts/t_01/chromes"] = (200, #"{"chromes":["# + oldChrome + "]}")
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (500, #"{"error":"down"}"#)
        paired = await model.confirmChrome(opened, offer: offer, name: "New Mac", replacing: old, shown: shown)
        XCTAssertFalse(paired)
        XCTAssertTrue(model.chromesError?.hasPrefix(Words.Chrome.notLoaded(why: "").trimmingCharacters(in: .whitespaces)) ?? false, model.chromesError ?? "")
        XCTAssertTrue(signer.prompts.isEmpty)
        XCTAssertTrue(confirms().isEmpty)

        // The same as shown: one Face ID, and the pairing carries exactly that.
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, grants)
        paired = await model.confirmChrome(opened, offer: offer, name: "New Mac", replacing: old, shown: shown)
        XCTAssertTrue(paired, model.chromesError ?? "")
        XCTAssertEqual(signer.prompts.filter { $0 == Words.Chrome.pairPrompt(name: "New Mac") }.count, 1)
        let sentBody = body(confirms().first)
        XCTAssertEqual(sentBody["replaces"] as? String, "chr_old")
        let carried = try XCTUnwrap(sentBody["carried"] as? [[String: Any]])
        XCTAssertEqual(carried.count, 1)
        XCTAssertEqual(carried.first?["grant"] as? String, "g1")
        XCTAssertEqual(carried.first?["sites"] as? [String], ["wikipedia.org"])
        Keychain.delete(AppModel.planqueAccount)
    }

    /// "Your Chrome" 5: an extension that proves `one_touch` under the code's secret is paired with one Face ID and one signature,
    /// `kiff.requests.v1` over the pairing it checks and KIFF's request for its view-only device. KIFF gets that signature as `v3`
    /// with the pairing's hash; planque's confirm carries it as `phone_sig`, with the account, `signed_at` and KIFF's hash. A flag
    /// whose proof doesn't hold (planque's own, say) gets the two signatures of today, as an older extension.
    func testAChromeThatChecksOneTouchIsPairedWithOneSignatureOverBoth() async throws {
        let signer = P256Signer()
        let model = await planqueModel(signer: signer)
        StubProtocol.responses["POST /v1/accounts/t_01/chromes/pairings"] = (201, #"{"pairing":"pr_1","lookup":"K7QF"}"#)
        let maybeOpened = await model.openChromePairing()
        let opened = try XCTUnwrap(maybeOpened)
        let chromeKey = P256.Signing.PrivateKey().publicKey.derRepresentation
        let exp = ISO8601DateFormatter().string(from: Date().addingTimeInterval(120))
        let kiffOffer = String(decoding: try JSONSerialization.data(withJSONObject: [
            "v": "kiff.pair.v1", "pub": PairingTests.pub, "name": "tafs for Chrome", "platform": "chrome", "kind": "extension",
            "nonce": PairingTests.nonce, "exp": exp, "key_store": "software"], options: [.sortedKeys]), as: UTF8.self)
        let tail = chromeKey + Data(kiffOffer.utf8)
        let proof = ChromePairing.base64URL(ChromePairing.hmac(opened.secret, ChromePairing.extensionProofLabel, tail))
        let oneTouch = ChromePairing.base64URL(ChromePairing.hmac(opened.secret, ChromePairing.oneTouchProofLabel, tail))
        func offer(oneTouchProof: String) throws -> PlanqueClient.ChromeOffer {
            let fields: [String: Any] = ["pairing": "pr_1", "status": "waiting_for_phone", "key": ChromePairing.base64URL(chromeKey), "proof": proof,
                                         "version": "0.2.2", "browser": "Chrome 131", "os": "macOS", "kiff_offer": kiffOffer,
                                         "one_touch": true, "one_touch_proof": oneTouchProof]
            let json = try JSONSerialization.data(withJSONObject: fields)
            StubProtocol.responses["GET /v1/accounts/t_01/chromes/pairings/pr_1"] = (200, String(decoding: json, as: UTF8.self))
            return try XCTUnwrap(try JSONDecoder().decode(PlanqueClient.ChromePairingState.self, from: json).offer)
        }
        StubProtocol.responses["POST /v1/me/pairings"] = (201, #"{"pairing":{"id":"pair_1","code":"XFI4MD","expires":"2026-11-23T21:00:00Z"}}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/chromes/pairings/pr_1/confirm"] = (200, #"{"chrome_id":"chr_1","name":"Work Mac"}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/chromes"] = (200, #"{"chromes":[{"chrome_id":"chr_1","name":"Work Mac"}]}"#)

        let proven = try offer(oneTouchProof: oneTouch)
        guard case .offered(let shown) = await model.chromePairingStep(opened) else { return XCTFail("a proven offer is shown") }
        XCTAssertEqual(shown, proven)
        StubProtocol.sent = []
        signer.prompts = []
        let paired = await model.confirmChrome(opened, offer: proven, name: "Work Mac")
        XCTAssertTrue(paired, model.chromesError ?? "")
        XCTAssertEqual(signer.prompts, [Words.Chrome.pairPrompt(name: "Work Mac")], "one Face ID, naming the Chrome")

        let kiffSent = try XCTUnwrap(StubProtocol.sent.first { $0.httpMethod == "POST" && $0.url?.path == "/v1/me/pairings" })
        let confirmSent = try XCTUnwrap(sent("POST", "planque.test", "/v1/accounts/t_01/chromes/pairings/pr_1/confirm").first)
        XCTAssertLessThan(try XCTUnwrap(StubProtocol.sent.firstIndex(of: kiffSent)), try XCTUnwrap(StubProtocol.sent.firstIndex(of: confirmSent)),
                          "KIFF's device first: a Chrome is never confirmed without it")
        let confirmBody = body(confirmSent)
        let signedAt = try XCTUnwrap(confirmBody["signed_at"] as? String)
        XCTAssertEqual(confirmBody["tenant"] as? String, "t_01")
        let kiffMessage = KIFFClient.requestMessage(tenant: "t_01", method: "POST", uri: "/v1/me/pairings", body: try XCTUnwrap(kiffSent.httpBody), signedAt: signedAt)
        let kiffHash = RequestsTogether.hash(kiffMessage)
        XCTAssertEqual(confirmBody["kiff_request_sha256"] as? String, kiffHash, "the hash of the request KIFF got")
        let confirmation = ChromePairing.confirmation(secret: opened.secret, chromeKey: chromeKey, name: "Work Mac", phoneKey: signer.approvalPublicKeyDER)
        let pairHash = RequestsTogether.hash(try ChromePairing.signedBytes(pairing: "pr_1", confirmation))
        let together = RequestsTogether.message(tenant: "t_01", signedAt: signedAt, pairHash, kiffHash)
        let raw = try XCTUnwrap(ChromePairing.base64URLDecoded(try XCTUnwrap(confirmBody["phone_sig"] as? String)))
        XCTAssertTrue(signer.approvalKey.publicKey.isValidSignature(try P256.Signing.ECDSASignature(rawRepresentation: raw), for: together),
                      "phone_sig is the one signature over both, as the extension rebuilds it")
        XCTAssertFalse(signer.approvalKey.publicKey.isValidSignature(try P256.Signing.ECDSASignature(rawRepresentation: raw),
                                                                     for: try ChromePairing.signedBytes(pairing: "pr_1", confirmation)), "not the pairing's alone")
        let header = try XCTUnwrap(kiffSent.value(forHTTPHeaderField: "KIFF-Device-Signature"))
        XCTAssertTrue(header.hasPrefix("t=\(signedAt),v3="), header)
        XCTAssertTrue(header.hasSuffix(",with=sha256:\(pairHash)"), "KIFF takes the pairing's hash as given")
        let der = try XCTUnwrap(Data(base64Encoded: String(try XCTUnwrap(header.split(separator: ",").first { $0.hasPrefix("v3=") }).dropFirst(3))))
        XCTAssertEqual(try P256.Signing.ECDSASignature(derRepresentation: der).rawRepresentation, raw, "the same signature both ways")

        // A flag whose proof doesn't hold under the code's secret: today's two signatures, and no one-touch fields.
        let unproven = try offer(oneTouchProof: proof)
        StubProtocol.sent = []
        signer.prompts = []
        let pairedTwice = await model.confirmChrome(opened, offer: unproven, name: "Work Mac")
        XCTAssertTrue(pairedTwice, model.chromesError ?? "")
        XCTAssertEqual(signer.prompts, [Words.Chrome.pairPrompt(name: "Work Mac")], "still one Face ID")
        let twice = body(sent("POST", "planque.test", "/v1/accounts/t_01/chromes/pairings/pr_1/confirm").first)
        XCTAssertNil(twice["tenant"])
        XCTAssertNil(twice["signed_at"])
        XCTAssertNil(twice["kiff_request_sha256"])
        let rawTwice = try XCTUnwrap(ChromePairing.base64URLDecoded(try XCTUnwrap(twice["phone_sig"] as? String)))
        XCTAssertTrue(signer.approvalKey.publicKey.isValidSignature(try P256.Signing.ECDSASignature(rawRepresentation: rawTwice),
                                                                    for: try ChromePairing.signedBytes(pairing: "pr_1", confirmation)), "the pairing's own")
        let kiffTwice = try XCTUnwrap(StubProtocol.sent.first { $0.httpMethod == "POST" && $0.url?.path == "/v1/me/pairings" }?.value(forHTTPHeaderField: "KIFF-Device-Signature"))
        XCTAssertTrue(kiffTwice.contains(",v1="), kiffTwice)
        XCTAssertFalse(kiffTwice.contains("with="))
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Only the approval key pairs a Chrome: a phone without one doesn't open a pairing, and says why.
    func testAPhoneWithoutAnApprovalKeyDoesntPairAChrome() async {
        let signer = P256Signer()
        signer.withApprovalKey = false
        let model = await planqueModel(signer: signer)
        StubProtocol.responses["POST /v1/accounts/t_01/chromes/pairings"] = (201, #"{"pairing":"pr_1","lookup":"K7QF"}"#)
        let opened = await model.openChromePairing()
        XCTAssertNil(opened)
        XCTAssertEqual(model.chromesError, Words.Chrome.pairNotStarted(why: Words.Approval.viewOnly))
        XCTAssertTrue(sent("POST", "planque.test", "/v1/accounts/t_01/chromes/pairings").isEmpty)
        Keychain.delete(AppModel.planqueAccount)
    }
}

// MARK: A second device of the account (the owner's iPad)

extension PlanqueTests {
    /// A device signed in after the phone set connected tools up never enrols itself: nothing on it asks. planque lists the
    /// account's connections to any device KIFF knows, so it reads them (as Android does) and lists them, and its Chromes, so
    /// Pair a Chrome shows as on the phone. The read enrols nothing: a connection's approval still sets the device up first.
    /// A planque that doesn't list to it leaves Connect apps' start line, not an error.
    func testADeviceNotSetUpItselfReadsTheAccountsConnectionsAndChromes() async throws {
        let model = await model(signer: FaceIDSigner(), vendor: StubVendor())
        XCTAssertFalse(model.planqueReady)
        XCTAssertFalse(model.readsConnections)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":["# + Self.grantJSONFor(status: "connected") + "]}")
        StubProtocol.responses["GET /v1/accounts/t_01/chromes"] = (200, #"{"chromes":[]}"#)
        StubProtocol.sent = []

        let read = await model.refreshConnections()
        XCTAssertTrue(read, model.connectionsReadError ?? "")
        XCTAssertTrue(model.readsConnections, "Connect apps lists the connections, not \"Start from Connected apps first\"")
        XCTAssertEqual(model.grants.map(\.id), ["g_01"])
        XCTAssertFalse(model.planqueReady, "a read enrols nothing")
        XCTAssertTrue(sent("POST", "planque.test", "/v1/accounts/t_01/enrolment").isEmpty)
        XCTAssertNotNil(model.chromes, "the Chromes are read once planque lists to this device: Pair a Chrome shows")
        XCTAssertEqual(sent("GET", "planque.test", "/v1/accounts/t_01/chromes").count, 1)
        // Read again: the Chromes aren't read a second time by it.
        _ = await model.refreshConnections()
        XCTAssertEqual(sent("GET", "planque.test", "/v1/accounts/t_01/chromes").count, 1)

        // planque doesn't list them to this device: no error line, Connect apps' start line instead.
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (403, #"{"error":"unknown device"}"#)
        let refused = await model.refreshConnections()
        XCTAssertFalse(refused)
        XCTAssertFalse(model.readsConnections)
        XCTAssertNil(model.connectionsReadError)

        // A sign-out forgets it: the next account's device starts unread.
        model.forgetSession()
        XCTAssertFalse(model.readsConnections)
    }

    /// Pairing a Chrome is one of planque's writes, which stay behind enrolment: on a device planque lists the account to but
    /// that never set itself up, Pair a Chrome sets it up first (its own Face ID, as a connection's approval does), then opens
    /// the pairing.
    func testPairingAChromeOnADeviceNotSetUpItselfSetsItUpFirst() async throws {
        let (kiff, planque, session) = clients()
        Keychain.delete(AppModel.planqueAccount)
        let cloud = TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: session)
        let model = AppModel(signer: P256Signer(), kiff: kiff, cloud: cloud, planque: planque, vendorSignIn: StubVendor())
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        StubProtocol.responses["GET /v1/me/devices"] = (200, #"{"devices":[{"id":"dev_phone01","this_device":true}]}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        model.readApprovalReadiness = { .ready }; model.checkApprovalReadiness()
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[]}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/chromes"] = (200, #"{"chromes":[]}"#)
        _ = await model.refreshConnections()
        XCTAssertTrue(model.readsConnections)
        XCTAssertFalse(model.planqueReady)

        StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = (200, #"{"tenant":"t_01","device":"ab12","kept":true}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/chromes/pairings"] = (201, #"{"pairing":"pr_1","lookup":"K7QF"}"#)
        StubProtocol.sent = []
        let opened = await model.openChromePairing()
        XCTAssertEqual(opened?.lookup, "K7QF", model.chromesError ?? "")
        XCTAssertTrue(model.planqueReady, "set up on the way")
        let order = StubProtocol.sent.compactMap { r -> String? in
            guard r.url?.host == "planque.test", r.httpMethod == "POST", let p = r.url?.path else { return nil }
            return p.hasSuffix("/enrolment") ? "enrolment" : p.hasSuffix("/chromes/pairings") ? "pairing" : nil
        }
        XCTAssertEqual(order.first, "enrolment")
        XCTAssertEqual(order.last, "pairing")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Disconnect on a device that lists the account's connections but never set itself up: no button it draws does nothing.
    /// It's set up first, behind its own Face ID, then the disconnect asks its own; a declined set-up sends planque nothing.
    func testDisconnectOnADeviceNotSetUpItselfSetsItUpFirst() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer, vendor: StubVendor())
        model.readApprovalReadiness = { .ready }; model.checkApprovalReadiness()
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grantJSON(status: "connected"))]}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/chromes"] = (200, #"{"chromes":[]}"#)
        _ = await model.refreshConnections()
        XCTAssertTrue(model.readsConnections)
        XCTAssertFalse(model.planqueReady)

        // Declined: nothing set up, nothing removed, and no "start from Connected apps first".
        signer.refuse = true
        StubProtocol.sent = []
        let declined = await model.disconnect(grantID: "g_01")
        XCTAssertFalse(declined)
        XCTAssertFalse(model.planqueReady)
        XCTAssertTrue(StubProtocol.sent.filter { $0.url?.host == "planque.test" && $0.httpMethod != "GET" }.isEmpty, "nothing written to planque")
        XCTAssertNil(model.lastError, "a declined Face ID is quiet")

        signer.refuse = false
        StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = (200, #"{"tenant":"t_01","device":"dev_phone01","kept":true}"#)
        StubProtocol.responses["DELETE /v1/accounts/t_01/grants/g_01"] = (200, grantJSON(status: "disconnected"))
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grantJSON(status: "disconnected"))]}"#)
        StubProtocol.sent = []
        let done = await model.disconnect(grantID: "g_01")
        XCTAssertTrue(done, model.lastError ?? "")
        XCTAssertTrue(model.planqueReady, "set up on the way")
        XCTAssertEqual(signer.prompts.first, "tafs.setup.v1|t_01", "the set-up's own Face ID first")
        XCTAssertEqual(signer.prompts.last, "tafs.disconnect.v1|t_01|g_01", "then the disconnect's")
        let order = StubProtocol.sent.compactMap { r -> String? in
            guard r.url?.host == "planque.test", let p = r.url?.path else { return nil }
            return r.httpMethod == "POST" && p.hasSuffix("/enrolment") ? "enrolment" : r.httpMethod == "DELETE" ? "disconnect" : nil
        }
        XCTAssertEqual(order, ["enrolment", "disconnect"])
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Every planque write a listing device draws a button for reads `planqueReads` and sets the device up first
    /// (`setUpForWrite`): Disconnect, a key's Sign in again, Change files, Clear removed, and a Chrome's Remove and Switch.
    /// None is left behind `planqueReady` alone, where an iPad not set up would tap it and nothing would happen.
    func testEveryWriteAListingDeviceDrawsSetsItUpFirst() throws {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/App/AppModel.swift")
        let app = try String(contentsOf: url, encoding: .utf8)
        for name in ["func disconnect(grantID: String)", "func giveKey(grantID:", "func changePicked(_ grant:",
                     "func clearRemovedConnections(_ ids:", "func removeChrome(_ chrome:", "func switchChrome(_ grant:"] {
            let start = try XCTUnwrap(app.range(of: name), name)
            let rest = app[start.upperBound...]
            let body = String(rest[..<(rest.range(of: "\n    func ")?.lowerBound ?? rest.endIndex)])
            XCTAssertTrue(body.contains("planqueReads"), "\(name) reads as a listing device does")
            XCTAssertFalse(body.contains("planqueReady,"), "\(name) isn't gated on enrolment alone")
            XCTAssertTrue(body.contains("await setUpForWrite(tenant: tenant)"), "\(name) sets a device not set up first")
            // Every Face ID on the way (the set-up's, and any of the write's own) is followed by the account check before the
            // next call to planque: another account by then writes nothing, never under the tenant read before it.
            for prompt in ["await setUpForWrite(tenant: tenant)", "await signer.sign(", "await signer.signApproval("] {
                var from = body.startIndex
                while let found = body.range(of: prompt, range: from..<body.endIndex) {
                    let after = body[found.upperBound...]
                    let upTo = after.range(of: "planque.")?.lowerBound ?? after.endIndex
                    XCTAssertTrue(after[..<upTo].contains("== accountGeneration"),
                                  "\(name): no account check after \(prompt) before planque is called")
                    from = found.upperBound
                }
            }
        }
    }

    // MARK: A new sign-in's list

    /// The hash a new sign-in's yes signs, by the shared cases (vectors/fresh-moves.json), as Android's `FreshMoves`.
    func testAFreshSignInsHashIsTheSharedVectors() throws {
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let vector = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent("vectors/fresh-moves.json"))) as? [String: Any])
        let cases = try XCTUnwrap(vector["cases"] as? [[String: Any]])
        XCTAssertFalse(cases.isEmpty)
        for c in cases {
            let moves = (c["moves"] as? [[String: String]] ?? []).map { FreshMove(id: $0["id"] ?? "", taf: $0["taf"] ?? "") }
            XCTAssertEqual(FreshMoves.sha256(moves), c["sha256"] as? String, c["name"] as? String ?? "")
        }
    }

    /// The hash a yes over the account a new sign-in landed on signs, by the shared cases (vectors/fresh-landed.json): the list's
    /// own hash and the whole one, each as planque works it out.
    func testTheLandedAccountsHashIsTheSharedVectors() throws {
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let vector = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent("vectors/fresh-landed.json"))) as? [String: Any])
        let cases = try XCTUnwrap(vector["cases"] as? [[String: Any]])
        XCTAssertFalse(cases.isEmpty)
        for c in cases {
            let name = c["name"] as? String ?? ""
            let moves = (c["moves"] as? [[String: String]] ?? []).map { FreshMove(id: $0["id"] ?? "", taf: $0["taf"] ?? "") }
            XCTAssertEqual(FreshMoves.sha256(moves), c["list_sha256"] as? String, name)
            XCTAssertEqual(FreshLanded.sha256(account: c["account"] as? String ?? "", mode: c["mode"] as? String ?? "", moves: moves), c["sha256"] as? String, name)
        }
    }

    /// The account a held new sign-in landed on, read on the grant (`fresh_landed`): drawn only whole, with planque's hash the one
    /// this phone works out; a list that moved, an account not told apart, a mode planque doesn't name, or a view of another
    /// shape takes no yes, and none of them fails the grant's read.
    func testTheLandedAccountIsReadOnTheGrantAndDrawnOnlyWhole() throws {
        let whole = #""fresh_landed":{"account_name":"Demo Shop","vendor_account":"acct_1Synthetic0A","mode":"test","list":[{"id":"grt_a1","taf":"Office pens buyer"}],"landed_sha256":"29cf201d55058b4621643d8ed8638656fe88543447ef27eb0bebfeac5bf01602","until":"2027-01-01T10:15:00Z"},"#
        func grant(_ landed: String) throws -> PlanqueClient.Grant {
            var json = PlanqueTests.grantJSONFor(status: "signed_in", signedIn: true)
            json.insert(contentsOf: landed, at: json.index(after: json.startIndex))
            return try KIFFClient.decoder.decode(PlanqueClient.Grant.self, from: Data(json.utf8))
        }
        let read = try XCTUnwrap(try grant(whole).freshLanded)
        XCTAssertEqual(read.accountName, "Demo Shop")
        XCTAssertEqual(read.list, [FreshMove(id: "grt_a1", taf: "Office pens buyer")])
        XCTAssertTrue(read.drawable, "the shared case, whole")
        XCTAssertFalse(try XCTUnwrap(try grant(whole.replacingOccurrences(of: "Office pens buyer", with: "Another taf")).freshLanded).drawable, "a list that moved")
        XCTAssertFalse(try XCTUnwrap(try grant(whole.replacingOccurrences(of: "acct_1Synthetic0A", with: "")).freshLanded).drawable, "no account told apart")
        XCTAssertFalse(try XCTUnwrap(try grant(whole.replacingOccurrences(of: #""mode":"test""#, with: #""mode":"sandbox""#)).freshLanded).drawable, "a mode planque doesn't name")
        XCTAssertFalse(try XCTUnwrap(try grant(#""fresh_landed":"yes","#).freshLanded).drawable, "another shape, and the grant still reads")
        XCTAssertNil(try grant("").freshLanded)
    }

    /// The yes over the account a held new sign-in landed on goes to `connect-landed` with the grant's digest and the hash this
    /// phone worked out, and nothing else: planque's body is strict, so a field more would refuse every yes.
    func testTheLandedYesSendsItsDigestAndItsOwnHashAlone() async throws {
        let (_, planque, _) = clients()
        planque.tenant = "t_01"
        planque.signer = { _ in "sig" }
        planque.deviceID = "dev_phone01"
        // Read as the app reads it, so its digest is checked over the bytes planque sent.
        StubProtocol.responses["GET /v1/accounts/t_01/grants/g_01"] = (200, grantJSON())
        let read = try await planque.grantAlone("g_01")
        let grant = try XCTUnwrap(read)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/connect-landed"] = (200, #"{"status":"connected"}"#)
        let hash = String(repeating: "a", count: 64)
        _ = try await planque.connectLanded(grant, landedSHA256: hash)
        let sent = body(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/connect-landed").last)
        XCTAssertEqual(Set(sent.keys), ["digest", "landed_sha256"], "no profile here, and nothing else")
        XCTAssertEqual(sent["digest"] as? String, grant.digest)
        XCTAssertEqual(sent["landed_sha256"] as? String, hash)
    }

    /// The grant read alone carries the list, outside what its digest covers; the yes over it sends this phone's own hash of
    /// it, on `connect-fresh` alone, and none where no list was drawn.
    func testAFreshYesSendsTheHashOfTheListItDrewOnConnectFreshAlone() async throws {
        let (_, planque, _) = clients()
        planque.tenant = "t_01"
        planque.signer = { _ in "sig" }
        planque.deviceID = "dev_phone01"
        let alone = "{" + #""fresh_moves":[{"id":"g_01","taf":"Refunds"},{"id":"g_02","taf":""}],"# + String(grantJSON().dropFirst())
        StubProtocol.responses["GET /v1/accounts/t_01/grants/g_01"] = (200, alone)
        let read = try await planque.grantAlone("g_01")
        let grant = try XCTUnwrap(read)
        XCTAssertTrue(grant.digestMatches, "the list is outside what the digest covers")
        let moves = try XCTUnwrap(grant.freshMoves)
        XCTAssertEqual(moves, [FreshMove(id: "g_01", taf: "Refunds"), FreshMove(id: "g_02", taf: "")])
        let hash = FreshMoves.sha256(moves)
        let approved = #"{"status":"approved","sign_in_url":"https://access.stripe.com/authorize?x=1"}"#
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/connect-fresh"] = (200, approved)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/approve"] = (200, approved)
        _ = try await planque.connectFresh(grant, withSHA256: hash)
        XCTAssertEqual(body(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/connect-fresh").last)["with_sha256"] as? String, hash)
        _ = try await planque.approve(grant)
        XCTAssertNil(body(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/approve").last)["with_sha256"], "never on an approve")
        _ = try await planque.connectFresh(grant)
        XCTAssertNil(body(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/connect-fresh").last)["with_sha256"], "none where no list was drawn")
        // A grant read alone with no list says nothing of the others.
        StubProtocol.responses["GET /v1/accounts/t_01/grants/g_01"] = (200, grantJSON())
        let readPlain = try await planque.grantAlone("g_01")
        let plain = try XCTUnwrap(readPlain)
        XCTAssertNil(plain.freshMoves)
    }
}
