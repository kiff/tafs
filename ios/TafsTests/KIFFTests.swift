import XCTest
@testable import Tafs

/// Answers requests from canned responses, and records what was sent. Each instance completes
/// one immutable request; shared mutable fixtures are locked, including delayed worker replies.
final class StubProtocol: URLProtocol, @unchecked Sendable {
    // Each is read and written behind one lock: a test sets them while URL loading reads
    // them on its own thread, and an unguarded dictionary crashed mid-change
    // (testADroppedConnectionKeepsPolling: "unrecognized selector … objectForKey:").
    private static let lock = NSLock()
    nonisolated(unsafe) private static var _responses: [String: (Int, String)] = [:]
    nonisolated(unsafe) private static var _sent: [URLRequest] = []
    nonisolated(unsafe) private static var _holdOnce: String?
    nonisolated(unsafe) private static var _thenRespond: [String: [String: (Int, String)]] = [:]
    nonisolated(unsafe) private static var _dropped: [String: [URLError.Code]] = [:]

    /// "METHOD path" → (status, body).
    static var responses: [String: (Int, String)] {
        get { lock.withLock { _responses } }
        set { lock.withLock { _responses = newValue } }
    }
    static var sent: [URLRequest] {
        get { lock.withLock { _sent } }
        set { lock.withLock { _sent = newValue } }
    }
    /// One request ("METHOD path") to hold until `release` is signalled; `arrived` says it came.
    static var holdOnce: String? {
        get { lock.withLock { _holdOnce } }
        set { lock.withLock { _holdOnce = newValue } }
    }
    /// Once a request ("METHOD path") is served, these responses replace others: what a
    /// server answers after it changed something.
    static var thenRespond: [String: [String: (Int, String)]] {
        get { lock.withLock { _thenRespond } }
        set { lock.withLock { _thenRespond = newValue } }
    }
    /// Requests ("METHOD path") whose next tries fail as the network does, in order: what
    /// iOS does to a socket while the app is in the background.
    static var dropped: [String: [URLError.Code]] {
        get { lock.withLock { _dropped } }
        set { lock.withLock { _dropped = newValue } }
    }

    /// The answer to one request, chosen in one step under the lock: a dropped try, or the
    /// response, after which `thenRespond` takes effect.
    private static func answer(_ key: String) -> (dropped: URLError.Code?, status: Int, body: String) {
        lock.withLock {
            if var codes = _dropped[key], !codes.isEmpty {
                let code = codes.removeFirst()
                _dropped[key] = codes
                return (code, 0, "")
            }
            // KIFF ends a session when asked, unless a test says otherwise.
            let (status, body) = _responses[key] ?? (key == "POST /v1/auth/device/logout" ? (200, "{}") : (404, #"{"error":"not stubbed"}"#))
            if let next = _thenRespond.removeValue(forKey: key) { _responses.merge(next) { $1 } }
            return (nil, status, body)
        }
    }
    static let arrived = DispatchSemaphore(value: 0)
    static let release = DispatchSemaphore(value: 0)

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        var request = self.request
        if request.httpBody == nil, let stream = request.httpBodyStream {
            stream.open()
            var data = Data()
            var buffer = [UInt8](repeating: 0, count: 4096)
            while stream.hasBytesAvailable {
                let n = stream.read(&buffer, maxLength: buffer.count)
                if n <= 0 { break }
                data.append(buffer, count: n)
            }
            stream.close()
            request.httpBody = data
        }
        Self.lock.withLock { Self._sent.append(request) }
        let path = request.url.map { $0.path + ($0.query.map { "?" + $0 } ?? "") } ?? ""
        var key = "\(request.httpMethod ?? "GET") \(path)"
        // What the phone can sign (`?can=`, on Setup's thread) and the chat's ask for a call's turns (`?spoken_turns=1`) don't
        // pick the stub: the read is answered as the same read without them, unless a test stubs it with them.
        if let url = request.url, url.query?.hasPrefix("can=") == true || url.query == "spoken_turns=1",
           Self.lock.withLock({ Self._responses[key] == nil }) {
            key = "\(request.httpMethod ?? "GET") \(url.path)"
        }
        if Self.holdOnce == key {
            Self.holdOnce = nil
            Self.arrived.signal()
            // Keep URL loading free to serve another request while this response is delayed.
            // Tests can then confirm a write before releasing an earlier, stale read.
            DispatchQueue.global().async { [self, request] in
                Self.release.wait()
                finishLoading(key, request: request)
            }
            return
        }
        finishLoading(key, request: request)
    }

    private func finishLoading(_ key: String, request: URLRequest) {
        let (dropped, status, body) = Self.answer(key)
        if let dropped {
            client?.urlProtocol(self, didFailWithError: URLError(dropped))
            return
        }
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}
}

/// tafs cloud's home list (#91), as tests serve it at `GET /v1/home`.
enum HomeJSON {
    /// A taf tafs cloud runs (`id` set) or another agent with Cards (`id` nil), holding `cards`.
    static func entry(agent: String, name: String, id: String? = "depl_1", status: String = "active", state: String? = nil,
                      cards: [String]? = nil, color: Int = 0, waiting: Int = 0) -> String {
        let ids = (cards ?? ["\(agent)-card"]).map { "\"\($0)\"" }.joined(separator: ",")
        let state = state ?? (id == nil ? "idle" : status == "paused" ? "paused" : "working")
        let idJSON = id.map { "\"\($0)\"" } ?? "null"
        let statusJSON = id == nil ? "null" : "\"\(status)\""
        let job = id == nil ? "null" : "\"refunds\""
        return #"{"id":\#(idJSON),"name":"\#(name)","job":\#(job),"kiff_agent":"\#(agent)","status":\#(statusJSON),"next_run":null,"last_run":null,"color":\#(color),"state":"\#(state)","waiting":\#(waiting),"card":{"ids":[\#(ids)],"active":true,"expires":null,"tools":[],"rules":[],"used":{},"usage_unknown":[]}}"#
    }

    static func list(_ tafs: [String] = [], others: [String] = [], removing: String = "[]") -> String {
        #"{"tafs":[\#(tafs.joined(separator: ","))],"others":[\#(others.joined(separator: ","))],"removing":\#(removing)}"#
    }

    /// Rae, run by tafs cloud as depl_1, acting as rae-k3f9 under its refund Card.
    static let rae = entry(agent: "rae-k3f9", name: "Rae", cards: ["rae-k3f9-stripe_refund"])
    static let empty = list()
}

@MainActor
final class KIFFTests: XCTestCase {
    /// A client whose requests are answered by `StubProtocol`, with nothing sent yet.
    private func makeClient() -> KIFFClient {
        StubProtocol.responses = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        return KIFFClient(baseURL: URL(string: "https://api.test")!, token: "dev_token", session: URLSession(configuration: config))
    }

    /// A Card that opens a category of call (irreversible, delete or money) is read only with KIFF's own words for it:
    /// the app words no Card itself, so without them the owner would sign what can't be undone without reading that it
    /// can't. Without KIFF's lines the draft is refused where every path reads it, before any Face ID,
    /// with words that say nothing was approved; with them, it's read and drawn in KIFF's words, as on Android and the Mac.
    func testACardThatOpensACategoryIsReadOnlyInKIFFsWords() async throws {
        let client = makeClient()
        let grant = #"{"action":"door_send_d1","title":"Send an email","opens":[{"class":"irreversible"}],"resources":{"parameter":"to","values":["sandbox-operator@desk.example"]}}"#
        func draft(_ lines: String) -> String {
            #"{"id":"dr_o","agent_id":"desk-1","status":"draft","version":"v1","cards":[{"grants":[\#(grant)],"on_exceed":"owner"\#(lines)}]}"#
        }
        let worded = #","lines":["Send an email · only to: sandbox-operator@desk.example","May do what can't be undone"]"#

        StubProtocol.responses["GET /v1/me/agent-drafts/dr_o"] = (200, draft(worded))
        let read = try await client.draft(id: "dr_o")
        XCTAssertFalse(read.opensUnworded)
        XCTAssertEqual(read.lines, ["Send an email · only to: sandbox-operator@desk.example", "May do what can't be undone"])
        XCTAssertEqual(read.cards?.first?.grants?.first?.opens, [.init(kind: "irreversible")])
        let raw = try await client.draftRaw(id: "dr_o")
        XCTAssertFalse(raw.draft.opensUnworded)

        // No lines, or an empty list of them: refused by both reads, and nothing else is asked of KIFF.
        for lines in ["", #","lines":[]"#] {
            StubProtocol.responses["GET /v1/me/agent-drafts/dr_o"] = (200, draft(lines))
            StubProtocol.sent = []
            do {
                _ = try await client.draft(id: "dr_o")
                XCTFail("a Card that opens a category was read without KIFF's words (\(lines))")
            } catch let refused as KIFFClient.CardWordsMissing {
                XCTAssertEqual(refused.errorDescription, Words.Approval.cardWordsMissing)
            }
            do {
                _ = try await client.draftRaw(id: "dr_o")
                XCTFail("allow from now on read a Card that opens a category without KIFF's words (\(lines))")
            } catch is KIFFClient.CardWordsMissing {}
            XCTAssertEqual(StubProtocol.sent.map { "\($0.httpMethod ?? "") \($0.url?.path ?? "")" },
                           ["GET /v1/me/agent-drafts/dr_o", "GET /v1/me/agent-drafts/dr_o"])
        }

        // The Card in force a draft revises, read as "now", and a Card it retires are read the same way.
        let revising = #"{"id":"dr_r","agent_id":"desk-1","status":"draft","version":"v2","cards":[{"revises":"c1","grants":[{"action":"door_answer_d1","title":"Answer with a fixed text"}],"lines":["Answer with a fixed text"],"current":{"id":"c1","grants":[\#(grant)]}}]}"#
        let retiring = #"{"id":"dr_t","agent_id":"desk-1","status":"draft","version":"v3","cards":[],"retires":[{"id":"c1","current":{"id":"c1","grants":[\#(grant)]}}]}"#
        for (id, body) in [("dr_r", revising), ("dr_t", retiring)] {
            StubProtocol.responses["GET /v1/me/agent-drafts/\(id)"] = (200, body)
            do {
                _ = try await client.draft(id: id)
                XCTFail("\(id): a Card the owner reads opens a category without KIFF's words")
            } catch is KIFFClient.CardWordsMissing {}
            let worded = body.replacingOccurrences(of: #""current":{"id":"c1","grants":[\#(grant)]}"#,
                                                   with: #""current":{"id":"c1","grants":[\#(grant)],"lines":["Send an email","May do what can't be undone"]}"#)
            XCTAssertNotEqual(worded, body)
            StubProtocol.responses["GET /v1/me/agent-drafts/\(id)"] = (200, worded)
            let read = try await client.draft(id: id)
            XCTAssertFalse(read.opensUnworded, id)
        }

        // A draft already signed is read as it is, so its status still reads: nothing is signed from it again.
        StubProtocol.responses["GET /v1/me/agent-drafts/dr_o"] = (200, draft("").replacingOccurrences(of: #""status":"draft""#, with: #""status":"confirmed""#))
        let signed = try await client.draft(id: "dr_o")
        XCTAssertTrue(signed.signed && signed.opensUnworded && !signed.refusedUnworded)

        // A Card scoped to some values (its recipients) and opening nothing is read the same way: only in KIFF's words.
        let scoped = #"{"id":"dr_s","agent_id":"desk-1","status":"draft","version":"v1","cards":[{"grants":[{"action":"door_answer_d1","title":"Answer with a fixed text","resources":{"parameter":"to","values":["sandbox-operator@desk.example"]}}]}]}"#
        StubProtocol.responses["GET /v1/me/agent-drafts/dr_s"] = (200, scoped)
        do {
            _ = try await client.draft(id: "dr_s")
            XCTFail("a Card scoped to its recipients was read without KIFF's words for them")
        } catch is KIFFClient.CardWordsMissing {}

        // A grant with a purchase rule and no opening (KIFF refuses such a Card today) is read the same way: only in KIFF's
        // words, never as a plain action with its purchase rule left out.
        let buys = #"{"id":"dr_b","agent_id":"buyer-1","status":"draft","version":"v1","cards":[{"grants":[{"action":"browse_pay_h1","title":"Pay a checkout","purchase":{"mode":"ask_each_time","currency":"EUR","per_purchase":500}}]}]}"#
        StubProtocol.responses["GET /v1/me/agent-drafts/dr_b"] = (200, buys)
        do {
            _ = try await client.draft(id: "dr_b")
            XCTFail("a Card with a purchase rule was read without KIFF's words for it")
        } catch is KIFFClient.CardWordsMissing {}
        let noRule = try KIFFClient.decoder.decode(KIFFClient.DraftCard.self, from: Data(#"""
        {"grants":[{"action":"browse_pay_h1","title":"Pay a checkout","purchase":null,"x":{"mode":"ask_each_time"}}]}
        """#.utf8))
        XCTAssertFalse(noRule.opensUnworded, "a null purchase rule is none")

        // A Card that opens nothing but has terms, with no words from KIFF for it, is refused the same way: the app words
        // no Card, so it would be signed with nothing drawn. Read with KIFF's lines by category, it is drawn in those alone.
        let plain = #"{"id":"dr_p","agent_id":"refunds-1","status":"draft","version":"v1","cards":[{"grants":[{"action":"stripe_refund","title":"Refund a payment","opens":[]}]}]}"#
        StubProtocol.responses["GET /v1/me/agent-drafts/dr_p"] = (200, plain)
        do {
            _ = try await client.draft(id: "dr_p")
            XCTFail("a Card with terms and none of KIFF's lines was read")
        } catch let refused as KIFFClient.CardWordsMissing {
            XCTAssertEqual(refused.errorDescription, Words.Approval.cardWordsMissing)
        }
        do {
            _ = try await client.draftRaw(id: "dr_p")
            XCTFail("allow from now on read a Card with terms and none of KIFF's lines")
        } catch is KIFFClient.CardWordsMissing {}
        // Worded by category alone, still refused: the Card's own lines are what every signing screen draws.
        let byCategory = plain.replacingOccurrences(of: #""cards":"#, with: #""category_lines":[{"group":"asks_first","category":"money","words":"Refund a payment"}],"cards":"#)
        XCTAssertNotEqual(byCategory, plain)
        StubProtocol.responses["GET /v1/me/agent-drafts/dr_p"] = (200, byCategory)
        do {
            _ = try await client.draft(id: "dr_p")
            XCTFail("read a Card with terms worded only by category")
        } catch is KIFFClient.CardWordsMissing {}
    }

    /// KIFF's lines are drawn on the signing screens as the Card in force draws them: no direction character (U+202E and
    /// the rest), so a name in a line can't reorder how an amount beside it reads, and a line left blank dropped. Lines that
    /// are all blank are none: a Card that opens a category is then refused as unworded, never signed with nothing drawn.
    func testKIFFsDraftLinesAreDrawnWithNoDirectionCharacter() async throws {
        let client = makeClient()
        let grant = #"{"action":"browse_pay_h1","title":"Pay a checkout","opens":[{"class":"money"}],"purchase":{"mode":"ask_each_time","currency":"EUR","per_purchase":500}}"#
        func draft(_ lines: String) -> String {
            #"{"id":"dr_d","agent_id":"buyer-1","status":"draft","version":"v1","cards":[{"grants":[\#(grant)],"lines":\#(lines)}]}"#
        }
        StubProtocol.responses["GET /v1/me/agent-drafts/dr_d"] = (200, draft(#"["May move money","Buys: up to €5 a purchase at \u202eelpmaxe.pohs\u202c"," ","\u2066\u2069"]"#))
        let read = try await client.draft(id: "dr_d")
        XCTAssertFalse(read.opensUnworded)
        XCTAssertEqual(read.lines, ["May move money", "Buys: up to €5 a purchase at elpmaxe.pohs"])
        XCTAssertFalse(read.lines.joined().unicodeScalars.contains { FileText.isDirection($0) })

        // Only blank or direction-only lines: none, so the Card that moves money is refused, before any Face ID.
        StubProtocol.responses["GET /v1/me/agent-drafts/dr_d"] = (200, draft(#"[" ","\u202e"]"#))
        do {
            _ = try await client.draft(id: "dr_d")
            XCTFail("a Card that moves money was read with no line of KIFF's to draw")
        } catch is KIFFClient.CardWordsMissing {}
    }

    /// Coach's own Cards go to KIFF from tafs cloud's body, never read back through `draft(id:)`: a Card in the body that
    /// opens a category or is scoped is signed only when the step drew KIFF's lines for it, Card for Card.
    func testCoachsOwnCardThatOpensOrIsScopedIsSignedOnlyWithKIFFsLinesDrawn() throws {
        func body(_ cards: [[String: Any]]) -> Data {
            try! JSONSerialization.data(withJSONObject: ["agent_id": "setup", "label": "Coach", "cards": cards])
        }
        let reads: [String: Any] = ["id": "coach-reads", "grants": [["action": "tafs_state"] as [String: Any]]]
        let opens: [String: Any] = ["id": "coach-desk", "grants": [["action": "door_send_d1", "opens": [["class": "irreversible"]]] as [String: Any]]]
        let scoped: [String: Any] = ["id": "coach-desk", "grants": [["action": "door_answer_d1", "resources": ["parameter": "to", "values": ["a@desk.example"]] as [String: Any]] as [String: Any]]]
        let words = [["Read your tafs"], ["Send an email · only to: a@desk.example", "May do what can't be undone"]]

        XCTAssertFalse(KIFFClient.cardsUnworded(body: body([reads, opens]), drawn: words), "each Card drawn with KIFF's lines")
        XCTAssertFalse(KIFFClient.cardsUnworded(body: body([reads]), drawn: [["Read your tafs"]]), "a Card that opens nothing, drawn")
        XCTAssertTrue(KIFFClient.cardsUnworded(body: body([opens, reads]), drawn: [["Read your tafs"]]),
                      "a preview that dropped the opening Card: the next Card's lines never stand in for it")
        XCTAssertTrue(KIFFClient.cardsUnworded(body: body([reads, reads]), drawn: [["Read your tafs"]]), "fewer Cards drawn than signed, whatever they grant")
        XCTAssertTrue(KIFFClient.cardsUnworded(body: body([reads, opens]), drawn: [["Read your tafs"], []]), "an opening drawn with no lines")
        XCTAssertTrue(KIFFClient.cardsUnworded(body: body([reads, scoped]), drawn: [["Read your tafs"], ["  "]]), "a scope drawn with blank lines")
        // Lines that draw nothing are none, like blank ones: an opening or a scope drawn only with them is unworded, and a
        // Card drawn only with them doesn't count as drawn.
        XCTAssertTrue(KIFFClient.cardsUnworded(body: body([reads, opens]), drawn: [["Read your tafs"], ["\u{200B}"]]), "an opening drawn with only a zero-width space")
        XCTAssertTrue(KIFFClient.cardsUnworded(body: body([reads, scoped]), drawn: [["Read your tafs"], ["\u{2060}\u{FEFF}", " \u{00AD}\u{200E}"]]), "a scope drawn with only hidden characters")
        XCTAssertTrue(KIFFClient.cardsUnworded(body: body([reads, reads]), drawn: [["Read your tafs"], ["\u{200B}"]]), "a Card drawn only with a zero-width space isn't drawn")
        XCTAssertFalse(KIFFClient.cardsUnworded(body: body([reads, opens]), drawn: [["Read your tafs"], ["May do what can\u{200B}'t be undone"]]), "one inside a line keeps it")
        XCTAssertTrue(KIFFClient.cardsUnworded(body: body([reads, opens]), drawn: [["Read your tafs"]]), "fewer Cards drawn than the body holds")
        XCTAssertTrue(KIFFClient.cardsUnworded(body: body([["grants": [["action": "x", "opens": "irreversible"] as [String: Any]]] as [String: Any]]), drawn: [["A line"]]), "an opening that isn't a list")
        XCTAssertTrue(KIFFClient.cardsUnworded(body: body([["grants": ["action": "door_send_d1", "opens": [["class": "irreversible"]]] as [String: Any]] as [String: Any]]), drawn: [["A line"]]),
                      "grants that aren't a list: never read as no grants")
        XCTAssertTrue(KIFFClient.cardsUnworded(body: body([["grants": ["door_send_d1"]] as [String: Any]]), drawn: [["A line"]]), "a grant that isn't an object")
        XCTAssertTrue(KIFFClient.cardsUnworded(body: Data("not json".utf8), drawn: words), "a body that doesn't read")
        XCTAssertTrue(KIFFClient.cardsUnworded(body: Data(#"{"cards":{"x":1}}"#.utf8), drawn: words), "cards that aren't a list")
        XCTAssertFalse(KIFFClient.cardsUnworded(body: body([["grants": [["action": "x", "opens": [] as [Any], "resources": NSNull()] as [String: Any]]] as [String: Any]]), drawn: [["A line"]]), "an empty opening list and a null scope")
    }

    /// The in-app sign-in's session, read as KIFF answers it: no `approval_mode` (an older KIFF) or `key` is a session
    /// that approves, `view` one that only views. The ask carries no token, and the device's own fields.
    func testTheInAppSessionIsReadAsKiffAnswersIt() async throws {
        let client = makeClient()
        StubProtocol.responses["POST /v1/auth/app/token"] = (200, #"{"access_token":"tok","token_type":"Bearer","expires_in":3600,"tenant":"t1","subject":"user_1"}"#)
        let token = try await client.appToken(code: "c", verifier: "v", termsVersion: "2026-11-20", publicKey: Data([1, 2, 3]),
                                              deviceName: "tafs on iPhone", platform: "ios")
        XCTAssertEqual(token.accessToken, "tok")
        XCTAssertFalse(token.viewOnly, "no approval_mode, as from an older KIFF: not view-only")
        XCTAssertNil(StubProtocol.sent.last?.value(forHTTPHeaderField: "Authorization"), "a sign-in carries no token")
        let body = try JSONDecoder().decode([String: String].self, from: try XCTUnwrap(StubProtocol.sent.last?.httpBody))
        XCTAssertEqual(body.filter { ["public_key", "device_name", "platform"].contains($0.key) },
                       ["public_key": "AQID", "device_name": "tafs on iPhone", "platform": "ios"])
        XCTAssertEqual(body["terms_version"], "2026-11-20")
        StubProtocol.responses["POST /v1/auth/app/token"] = (200, #"{"access_token":"tok","token_type":"Bearer","expires_in":3600,"tenant":"t1","subject":"user_1","approval_mode":"view"}"#)
        let view = try await client.appToken(code: "c", verifier: "v", termsVersion: "2026-11-20")
        XCTAssertTrue(view.viewOnly)
        StubProtocol.responses["POST /v1/auth/app/token"] = (200, #"{"access_token":"tok","token_type":"Bearer","expires_in":3600,"tenant":"t1","subject":"user_1","approval_mode":"key"}"#)
        let keyed = try await client.appToken(code: "c", verifier: "v", termsVersion: "2026-11-20")
        XCTAssertFalse(keyed.viewOnly)
    }

    /// Where KIFF isn't offered, a new sign-in is refused in KIFF's own words, by its code; any other 403 keeps the app's.
    func testARegionRefusalShowsKiffsWordsAndNoOther403Does() async throws {
        let client = makeClient()
        let words = "KIFF isn't available where you are right now. We offer it only in the countries and regions where Anthropic's Claude is available."
        StubProtocol.responses["POST /v1/auth/app/token"] = (403, #"{"error":"region_unsupported","code":"region_unsupported","message":"\#(words)"}"#)
        do {
            _ = try await client.appToken(code: "c", verifier: "v", termsVersion: "2026-11-20")
            XCTFail("expected the region refusal")
        } catch let error as KIFFClient.KIFFError {
            XCTAssertEqual(error, .regionUnsupported(words: words))
            XCTAssertEqual(error.localizedDescription, words)
        }
        // Another 403, words or not: the app's own line, never the server's text.
        StubProtocol.responses["POST /v1/auth/app/token"] = (403, #"{"error":"forbidden","code":"plan_required","message":"Some server text"}"#)
        do {
            _ = try await client.appToken(code: "c", verifier: "v", termsVersion: "2026-11-20")
            XCTFail("expected a refusal")
        } catch {
            XCTAssertEqual(error.localizedDescription, Words.Error.notAllowed)
        }
    }

    /// Signing in inside the app while KIFF has it off (`unsupported_client`, K5's stop): said plainly, in KIFF's words
    /// when it sends them, else the app's line, never "didn't understand each other".
    func testInAppSignInThatIsntOnSaysSoPlainly() async throws {
        let client = makeClient()
        StubProtocol.responses["GET /v1/auth/app/terms"] = (400, #"{"error":"unsupported_client","error_description":"signing in inside the app isn't on yet"}"#)
        do {
            _ = try await client.appTermsVersion()
            XCTFail("expected the refusal")
        } catch let error as KIFFClient.KIFFError {
            XCTAssertEqual(error, .signInNotOn(words: nil))
            XCTAssertEqual(error.localizedDescription, "Signing in inside the app isn't on yet.")
        }
        let words = "Signing in inside tafs isn't open yet. Use Sign in with KIFF."
        StubProtocol.responses["GET /v1/auth/app/terms"] = (400, #"{"error":"unsupported_client","words":"\#(words)"}"#)
        do {
            _ = try await client.appTermsVersion()
            XCTFail("expected the refusal")
        } catch {
            XCTAssertEqual(error.localizedDescription, words, "KIFF's words when it sends them")
        }
        // Another 400 on another path keeps the app's own line.
        StubProtocol.responses["POST /v1/pair/claim"] = (400, #"{"error":"unsupported_client"}"#)
        do {
            _ = try await client.claimPairing(nonce: "n", pub: "p", proof: "x", termsVersion: "2026-11-20")
            XCTFail("expected a refusal")
        } catch {
            XCTAssertNotEqual(error.localizedDescription, "Signing in inside the app isn't on yet.")
        }
    }

    func testHeldCallsDecodeAndMap() async throws {
        let client = makeClient()
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, """
        {"exceptions":[{"id":"ce_1","proposal_id":"p1","subject":"refund-agent","action":"refund_order","title":"Refund an order","entity_id":"ord_4502",
          "status":"held","breaches":[{"mandate_id":"m1","outcome":"per_action_exceeded","quantity":"sum(amount_cents)","limit":15000,"used":0,"draw":48000,"reason":"Over $150 each"}],
          "parameters":{"amount_cents":48000},"next_steps":["return first"],
          "created_at":"2026-10-14T10:41:00.123Z","expires_at":"2026-10-14T10:51:00Z"}]}
        """)
        let calls = try await client.heldCalls()
        XCTAssertEqual(StubProtocol.sent.last?.value(forHTTPHeaderField: "Authorization"), "Bearer dev_token")

        let held = KIFFMapping.held(calls[0], tafID: UUID())
        XCTAssertEqual(held.kiffID, "ce_1")
        XCTAssertEqual(held.proposed.amount, .bare(48000), "no declared unit: a bare number, never US cents")
        XCTAssertEqual(held.reason, Words.Card.Outcome.overOneAction, "no reason_text: the outcome's shared words, never KIFF's machine reason")
        XCTAssertEqual(held.nextSteps, ["return first"])
        XCTAssertEqual(held.proposed.summary, "Refund an order ord_4502", "the title, never the tool's name, on an approval")
    }

    func testAHeldAskOnThreeLinesDrawsThreeLines() async throws {
        let client = makeClient()
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"""
        {"exceptions":[{"id":"ce_9","subject":"invoices-agent","action":"send_client_invoice","title":"Send an invoice","entity_id":"tc_1",
          "status":"held","breaches":[],"reason_text":"Send invoice F-2026-014 to Acme, 1,200.00 EUR\nTo: billing@acme.example\r\nSubject: Invoice\u0007 F-2026-014\u202E",
          "arguments":{"id":"inv_1"},"created_at":"2026-11-28T10:41:00Z"}]}
        """#)
        let calls = try await client.heldCalls()
        let held = KIFFMapping.held(calls[0], tafID: UUID())
        let lines = held.reasonLines?.components(separatedBy: "\n")
        XCTAssertEqual(lines, ["Send invoice F-2026-014 to Acme, 1,200.00 EUR", "To: billing@acme.example", "Subject: Invoice  F-2026-014"],
                       "three lines as KIFF sent them, for the card; another control character is a space and a direction character is gone")
        XCTAssertFalse(held.reason.contains("\n"), "reason stays one line: the notification, the watch, the Record and its sentences read it")
        XCTAssertEqual(held.reason, "Send invoice F-2026-014 to Acme, 1,200.00 EUR To: billing@acme.example  Subject: Invoice  F-2026-014")
    }

    func testAOneLineHeldReasonHasNoSeparateLines() async throws {
        let client = makeClient()
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"""
        {"exceptions":[{"id":"ce_8","subject":"a","action":"refund_order","entity_id":"o1","status":"held","breaches":[],
          "reason_text":"Over $150 each","created_at":"2026-11-28T10:41:00Z"}]}
        """#)
        let held = KIFFMapping.held(try await client.heldCalls()[0], tafID: UUID())
        XCTAssertNil(held.reasonLines, "one line: the pill draws reason")
        XCTAssertEqual(held.reason, "Over $150 each")
    }

    func testVisibleLinesKeepsBreaksAndNothingElse() {
        XCTAssertEqual(KIFFMapping.visibleLines("a\nb\r\nc\rd"), "a\nb\nc\nd")
        XCTAssertEqual(KIFFMapping.visibleLines("one\tline\u{202E}"), "one line")
        XCTAssertEqual(KIFFMapping.visible("a\nb"), "a b", "everywhere else, a break is still a space")
    }

    func testAnswersHitTheRightEndpoints() async throws {
        let client = makeClient()
        StubProtocol.responses["POST /v1/me/card-exceptions/ce_1/approve-once"] = (200, #"{"id":"ce_1"}"#)
        StubProtocol.responses["POST /v1/me/card-exceptions/ce_2/reject"] = (200, #"{"id":"ce_2"}"#)
        try await client.approveOnce("ce_1")
        try await client.reject("ce_2", nextStep: "return first")
        XCTAssertEqual(String(data: StubProtocol.sent.last?.httpBody ?? Data(), encoding: .utf8), #"{"next_step":"return first"}"#)
    }

    func testUnauthorizedIsItsOwnError() async {
        let client = makeClient()
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (401, #"{"error":"bad token"}"#)
        do {
            _ = try await client.heldCalls()
            XCTFail("expected unauthorized")
        } catch let error as KIFFClient.KIFFError {
            XCTAssertEqual(error, .unauthorized)
        } catch {
            XCTFail("unexpected \(error)")
        }
    }

    /// A held call's decimal arguments read as written, never in exponent form (#104 review).
    func testADecimalArgumentIsWrittenPlainly() throws {
        let json = #"{"rate":1.5e-05,"share":0.1,"amount":2550,"weight":2.5}"#
        let args = try KIFFClient.decoder.decode([String: KIFFClient.CardException.ArgumentText].self, from: Data(json.utf8))
        XCTAssertEqual(args["rate"]?.text, "0.000015")
        XCTAssertEqual(args["share"]?.text, "0.1")
        XCTAssertEqual(args["amount"]?.text, "2550")
        XCTAssertEqual(args["weight"]?.text, "2.5")
    }

    /// A held list read from KIFF's own bytes: every digit sent, a number past 100 written digits as sent, a key sent
    /// twice as the last, which is what runs (contracts/held-arguments.json, cases 6 and 7). `JSONDecoder` alone reads
    /// numbers through `Double` and would round them.
    func testAHeldCallsNumbersAreReadAsSent() throws {
        let json = #"{"exceptions":[{"id":"ce_1","subject":"a","action":"x","entity_id":"e","status":"held","breaches":[],"created_at":"2026-11-27T16:00:00Z","arguments":{"long":0.12345678901234567890,"id_like":12345678901234567.89,"big":98765432109876543210987,"huge":1e400,"small":1e-400,"neg":-1E+400,"zero":0e500,"to":"first","to":"last","n":{"a":1.50,"a":2.0}}}]}"#
        let held = try XCTUnwrap(KIFFClient.heldRead(Data(json.utf8)).calls.first)
        XCTAssertEqual(KIFFMapping.details(of: held), [
            "big: 98765432109876543210987", "huge: 1e400", "id_like: 12345678901234567.89", "long: 0.1234567890123456789",
            "n:", "  a: 2", "neg: -1E+400", "small: 1e-400", "to: last", "zero: 0",
        ])
    }

    /// A number KIFF also lists as a parameter is still written under Details, but the one the amount line draws above, and
    /// that one only while it carries exactly the figure drawn: a coupon's percent or month count left out would show nowhere,
    /// and a person would say yes to a figure they can't read. An "Amount" beside an "amount", or an amount of another value,
    /// is what goes to the vendor, so it's written.
    func testEveryFigureIsWrittenButTheOneTheAmountLineDraws() throws {
        func held(_ arguments: String) throws -> KIFFClient.CardException {
            let json = #"{"exceptions":[{"id":"ce_p","subject":"a","action":"x","entity_id":"e","status":"held","breaches":[],"created_at":"2026-11-27T16:00:00Z","parameters":{"percent_off":50,"duration_in_months":2,"amount":1500},"parameter_units":{"amount":{"unit":"EUR","scale":2}},"arguments":\#(arguments)}]}"#
            return try XCTUnwrap(KIFFClient.heldRead(Data(json.utf8)).calls.first)
        }
        let coupon = try held(#"{"amount":1500,"duration_in_months":2,"kiff_reason":"r","name":"A coupon","percent_off":50}"#)
        XCTAssertEqual(KIFFMapping.amountKey(of: coupon), "amount")
        XCTAssertEqual(KIFFMapping.details(of: coupon), ["duration_in_months: 2", "name: A coupon", "percent_off: 50"])
        let twice = try held(#"{"Amount":9999,"amount":1500,"duration_in_months":2,"name":"A coupon","percent_off":50}"#)
        XCTAssertEqual(KIFFMapping.details(of: twice), ["Amount: 9999", "duration_in_months: 2", "name: A coupon", "percent_off: 50"])
        let differs = try held(#"{"amount":9999,"name":"A coupon"}"#)
        XCTAssertEqual(KIFFMapping.details(of: differs), ["amount: 9999", "name: A coupon"])
        // Named in another case only, carrying the figure drawn: it stands for the amount, and isn't written twice.
        let other = try held(#"{"Amount":1500,"name":"A coupon"}"#)
        XCTAssertEqual(KIFFMapping.details(of: other), ["name: A coupon"])
    }

    /// Each held call is read on its own: a daily-count hold (a send held on the Card's calls a day) reads beside one of a
    /// shape this app doesn't read, which alone is left out and counted. Needs you never loses every call KIFF holds to one.
    func testOneHeldCallThatDoesntReadLeavesTheOthersInNeedsYou() throws {
        let daily = #"{"id":"ce_day","subject":"mail-taf","action":"OUTLOOK_REPLY","entity_id":"call_1","status":"held","created_at":"2026-12-05T11:03:00Z","#
            + #""breaches":[{"outcome":"limit_reached","quantity":"count","limit":10,"used":10,"draw":1,"window":"day"}]}"#
        let odd = #"{"id":"ce_odd","subject":"mail-taf","action":"OUTLOOK_REPLY","entity_id":"call_2","status":"held","created_at":"2026-12-05T11:04:00Z","#
            + #""breaches":[{"outcome":"limit_reached","quantity":"count","limit":"ten"}]}"#
        // An each-call hold with its approval window: asked before every send, open until KIFF's expiry.
        let each = #"{"id":"ce_each","subject":"mail-taf","action":"OUTLOOK_REPLY","entity_id":"call_3","status":"held","created_at":"2026-12-05T11:05:00Z","#
            + #""expires_at":"2026-12-05T11:13:00Z","breaches":[{"outcome":"per_action_exceeded","quantity":"count","limit":0}]}"#
        let noID = #"{"subject":"mail-taf","status":"held"}"#
        let read = try KIFFClient.heldRead(Data(("{\"exceptions\":[" + [daily, odd, each, noID].joined(separator: ",") + "]}").utf8))
        XCTAssertEqual(read.calls.map(\.id), ["ce_day", "ce_each"], "every call that reads stays, in KIFF's order")
        XCTAssertNotNil(read.calls.last?.expiresAt, "the each-call hold keeps its approval window")
        XCTAssertEqual(read.unread, 2, "the two that don't read are counted, not dropped unseen")
        let breach = try XCTUnwrap(read.calls.first?.breaches.first)
        XCTAssertEqual([breach.outcome, breach.quantity, breach.window], ["limit_reached", "count", "day"])
        XCTAssertEqual([breach.limit, breach.used, breach.draw], [10, 10, 1])
        XCTAssertEqual(try KIFFClient.heldRead(Data(("{\"exceptions\":[" + odd + "]}").utf8)).calls, [], "none read: an empty list, never an error")
        // A body that isn't KIFF's list still fails the read, so it's never taken for "nothing held".
        XCTAssertThrowsError(try KIFFClient.heldRead(Data(#"{"error":"unavailable"}"#.utf8)).calls)
    }

    /// A held call is approved only when everything the owner must see before saying yes reads: KIFF's line, amount, every
    /// argument (where a send's recipient is) and the mail. One that was sent and doesn't read leaves Refuse only; the taf's
    /// own words count neither way.
    func testAHeldCallReadOnlyInPartIsRefusedOnly() throws {
        func call(_ id: String, _ extra: String) -> String {
            #"{"id":""# + id + #"","subject":"mail-taf","action":"OUTLOOK_REPLY","entity_id":"call_1","status":"held","#
                + #""created_at":"2026-12-05T11:03:00Z","reason_text":"Over 10 sends a day","#
                + #""breaches":[{"outcome":"limit_reached","quantity":"count","limit":10,"used":10,"draw":1,"window":"calendar_day"}]"#
                + extra + "}"
        }
        let lines = #","summary":"Reply to an email","details":["to: ana@example.com","subject: Re: invoice"]"#
        let arguments = #","arguments":{"to":"ana@example.com","subject":"Re: invoice"}"#
        let whole = call("ce_whole", lines + arguments + #","mail":{"to":["ana@example.com"],"subject":"Re: invoice","body":"Hi"},"taf_about":7"#)
        let noArguments = call("ce_no_args", lines + #","arguments":"to ana""#)
        let detailsOnly = call("ce_details_only", lines)
        let unavailable = call("ce_unavailable", #","summary":"Reply to an email","details":[],"arguments_unavailable":true"#)
        let mailWithoutTo = call("ce_mail", lines + arguments + #","mail":{"subject":"Re: invoice","body":"Hi"}"#)
        let amountAsText = call("ce_amount", lines + arguments + #","amount":"€5","mail":{"to":["ana@example.com"],"subject":"Re: invoice","body":"Hi"}"#)
        let summaryAsList = call("ce_summary", #","summary":["Reply"],"details":[]"#)
        let read = try KIFFClient.heldRead(Data(("{\"exceptions\":[" + [whole, noArguments, detailsOnly, unavailable, mailWithoutTo,
                                                                         amountAsText, summaryAsList].joined(separator: ",") + "]}").utf8))
        XCTAssertEqual(read.unread, 0, "each is listed: read in part isn't left out")
        let partly = Dictionary(uniqueKeysWithValues: read.calls.map { ($0.id, $0.partlyRead) })
        XCTAssertEqual(partly["ce_whole"], false, "everything reads; the taf's own words that don't read count neither way")
        for id in ["ce_no_args", "ce_details_only", "ce_unavailable", "ce_mail", "ce_amount", "ce_summary"] {
            XCTAssertEqual(partly[id], true, id)
        }
        let shown = read.calls.map { KIFFMapping.held($0, tafID: UUID()) }
        XCTAssertEqual(shown.first?.partlyRead, nil)
        XCTAssertEqual(shown.first?.approvableOnce, true)
        XCTAssertEqual(shown.first.map { [$0.offersRefuse, $0.offersChange, $0.offersNextSteps] }, [true, true, true])
        for held in shown.dropFirst() {
            XCTAssertEqual(held.partlyRead, true)
            XCTAssertFalse(held.approvableOnce, "never Approve once")
            // Refuse only: the card's Refuse stays (the owner isn't left to wait out the hold), and nothing else answers.
            XCTAssertTrue(held.offersRefuse, "Refuse is drawn")
            XCTAssertFalse(held.offersChange, "no Change, even on a mail that read")
            XCTAssertFalse(held.offersNextSteps)
        }
        XCTAssertNotNil(shown.first(where: { $0.kiffID == "ce_amount" })?.mail, "the mail read; only the amount didn't")
        // The same holds for the one call read again before an answer.
        let (rest, byID, unreadArguments) = HeldArgumentsReader.apart(Data(noArguments.utf8))
        XCTAssertNil(byID["ce_no_args"])
        XCTAssertEqual(unreadArguments, ["ce_no_args"])
        XCTAssertFalse(String(decoding: rest, as: UTF8.self).contains("to ana"))
    }

    /// Case 7's edge: 100 written digits are written out, 101 are as sent, and an exponent too large to work with
    /// returns at once, as sent.
    func testANumberPastAHundredDigitsIsWrittenAsSent() {
        XCTAssertEqual(HeldArgumentsReader.plainLiteral("1e99"), "1" + String(repeating: "0", count: 99))
        XCTAssertEqual(HeldArgumentsReader.plainLiteral("1e-99"), "0." + String(repeating: "0", count: 98) + "1")
        XCTAssertEqual(HeldArgumentsReader.plainLiteral("1.000e-99"), "0." + String(repeating: "0", count: 98) + "1")
        XCTAssertEqual(HeldArgumentsReader.plainLiteral("1234567890e90"), "1234567890" + String(repeating: "0", count: 90))
        for sent in ["1e100", "1e-100", "1e400", "1e-400", "-1E+400", "1e999999999", "-2.5E+999999999", "1000e2147483647",
                     "1e99999999999999999999", "1234567890e91"] {
            XCTAssertEqual(HeldArgumentsReader.plainLiteral(sent), sent)
        }
        XCTAssertEqual(HeldArgumentsReader.plainLiteral("0e500"), "0")
        XCTAssertEqual(HeldArgumentsReader.plainLiteral("0e99999999999999999999"), "0")
        XCTAssertEqual(HeldArgumentsReader.plainLiteral("-0.0"), "0")
        XCTAssertEqual(HeldArgumentsReader.plainLiteral("1.5e-05"), "0.000015")
        XCTAssertEqual(HeldArgumentsReader.plainLiteral("1E+3"), "1000")
        XCTAssertEqual(HeldArgumentsReader.plainLiteral("-0.5"), "-0.5")
        // What JSONDecoder's fallback wrote is unchanged.
        XCTAssertEqual(HeldArgumentsReader.plainLiteral(KIFFClient.CardException.ArgumentText.plain(0.000015)), "0.000015")
    }

    /// Not JSON, or nested past what KIFF holds, doesn't read; the decoded arguments then stay.
    func testHeldBytesThatDontReadAreNotArguments() {
        XCTAssertNil(HeldArgumentsReader.parse(Data((String(repeating: "[", count: 100) + "1" + String(repeating: "]", count: 100)).utf8)))
        for bad in [#"{"a": 1"#, #"{"a" 1}"#, "{} x", #"{"a": tru}"#, #"{"a": 01}"#, ""] {
            XCTAssertNil(HeldArgumentsReader.parse(Data(bad.utf8)), bad)
        }
        XCTAssertEqual(HeldArgumentsReader.parse(Data(#"{"e":"\u00e9","s":"a\nb"}"#.utf8)), .object(["e": .text("é"), "s": .text("a\nb")]))
    }

    /// The home list is tafs cloud's (#91): the app shows each entry as it is, its state in
    /// the app's words and its Card's lines and use in KIFF's units.
    func testATafFromTafsCloudIsShownAsItIs() throws {
        let json = #"""
        {"tafs":[{"id":"taf-1","name":"Rae","job":"refunds","kiff_agent":"rae","status":"active","next_run":null,"last_run":null,
          "color":3,"state":"working","waiting":0,
          "card":{"ids":["m1"],"active":true,"expires":null,"tools":["Refund a payment","list_charges"],
            "rules":[{"action":"refund","label":"Refund a payment","outside":"hold","per_action":{"minor":15000,"unit":"USD","scale":2},
                      "per_window":{"minor":200000,"unit":"USD","scale":2},"count_per_window":10,"window":"day"}],
            "used":{"refund":{"minor":21200,"unit":"USD","scale":2}},"usage_unknown":["list_charges"]}}],
         "others":[{"id":null,"name":"support-demo","job":null,"kiff_agent":"support-demo","status":null,"next_run":null,"last_run":null,
          "color":4,"state":"idle","waiting":0,
          "card":{"ids":["m2"],"active":true,"expires":null,"tools":[],"rules":[],"used":{},"usage_unknown":[]}}],
         "removing":[]}
        """#
        let home = try KIFFClient.decoder.decode(TafsCloud.Home.self, from: Data(json.utf8))
        let rae = KIFFMapping.taf(home.tafs[0], id: UUID(), owner: "You")
        XCTAssertEqual(rae.name, "Rae")
        XCTAssertEqual(rae.state, .working)
        XCTAssertEqual(rae.now, "Running")
        XCTAssertEqual(rae.colorIndex, 3, "tafs cloud's colour")
        XCTAssertEqual(rae.tools, ["Refund a payment", "list_charges"])
        let rule = try XCTUnwrap(rae.card.rules.first)
        XCTAssertEqual(rule.label, "Refund a payment")
        XCTAssertEqual(rule.perAction, Money(minor: 15000, currency: "USD", scale: 2), "$150.00 each, in KIFF's unit")
        XCTAssertEqual(rule.perWindow, Money(minor: 200000, currency: "USD", scale: 2))
        XCTAssertEqual(rule.countPerWindow, 10)
        XCTAssertEqual(rae.used["refund"], Money(minor: 21200, currency: "USD", scale: 2))
        XCTAssertEqual(rae.usageUnknown, ["list_charges"])
        XCTAssertEqual(rae.kiffCardIDs, ["m1"])
        XCTAssertNil(rae.card.expires, "no end date")
        XCTAssertEqual(home.tafs[0].cloudTaf?.id, "taf-1")

        let demo = KIFFMapping.taf(home.others[0], id: UUID(), owner: "You")
        XCTAssertEqual(demo.state, .idle)
        XCTAssertNil(home.others[0].cloudTaf, "an agent tafs doesn't run has no chat or schedule")
    }

    /// A taf that works from its chat stays one on its page (kiff/tafs#206 section 2): no Run
    /// now, Pause or "On its schedule".
    func testATafThatWorksFromItsChatKeepsItInItsCloudTaf() throws {
        let json = #"""
        {"id":"taf-2","name":"Refunds","job":"refunds","unscheduled":true,"kiff_agent":"refunds-k3f9","status":"active","next_run":null,"last_run":null,
         "color":1,"state":"working","waiting":0,
         "card":{"ids":["m1"],"active":true,"expires":null,"tools":[],"rules":[],"used":{},"usage_unknown":[]}}
        """#
        let taf = try KIFFClient.decoder.decode(TafsCloud.HomeTaf.self, from: Data(json.utf8))
        XCTAssertEqual(taf.cloudTaf?.worksFromChat, true)
        // Home's line is the app's own only where tafs cloud sends none.
        let mapped = KIFFMapping.taf(taf, id: UUID(), owner: "You")
        XCTAssertEqual(mapped.state, .idle)
        XCTAssertEqual(mapped.now, Words.Taf.Now.worksFromChat)
    }

    /// A taf with no schedule reads tafs cloud's own line on Home ("Works from its doors and its chat" for one with an
    /// open door), never the app's "Works from its chat" over it; a blank line falls back to the app's.
    func testATafWithNoScheduleReadsTafsCloudsLine() throws {
        func taf(_ work: String) throws -> Taf {
            let json = #"""
            {"id":"taf-3","name":"Support","job":"support","unscheduled":true,"kiff_agent":"support-k1","status":"active","next_run":null,"last_run":null,
             "color":1,"state":"working","waiting":0,\#(work)
             "card":{"ids":["m1"],"active":true,"expires":null,"tools":[],"rules":[],"used":{},"usage_unknown":[]}}
            """#
            return KIFFMapping.taf(try KIFFClient.decoder.decode(TafsCloud.HomeTaf.self, from: Data(json.utf8)), id: UUID(), owner: "You")
        }
        let doors = try taf(#""work":{"status":"idle","line":"Works from its doors and its \u202echat"},"#)
        XCTAssertEqual(doors.state, .idle)
        XCTAssertEqual(doors.now, "Works from its doors and its chat", "tafs cloud's line, with no direction character")
        XCTAssertEqual(doors.workLine, "Works from its doors and its chat", "the same line for its Activity's runs")
        let blank = try taf(#""work":{"status":"idle","line":"  "},"#)
        XCTAssertEqual(blank.now, Words.Taf.Now.worksFromChat, "a blank line is none")
        XCTAssertNil(blank.workLine, "so its runs say the app's own words")
    }

    /// After any install the taf list is read again, not only after one that brought a Card: a dial-only version changes
    /// when the taf runs, and Home must show its new next run at once (the owner saw "Next run 19:00" after a */15 install).
    func testEveryInstallReadsTheTafListAgain() throws {
        let src = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("Tafs/App/AppModel.swift"), encoding: .utf8)
        let start = try XCTUnwrap(src.range(of: "checksNotMoved[tafID] = live.notMoved.map"))
        let end = try XCTUnwrap(src.range(of: "if let answering = approving ?? heldCoachInstall(of: tafID, n: version.n)"))
        let after = String(src[start.upperBound..<end.lowerBound])
        XCTAssertTrue(after.contains("await refresh()"), "the list is read again after the install")
        XCTAssertFalse(after.contains("if sw.draft != nil {"), "for every install, not only one with a Card")
    }

    /// "Working" only while a run is open (tafs cloud's (2b)): a scheduled taf that's on between runs reads ready, in tafs
    /// cloud's `work.line`; one with a run open reads working; a list without `work` keeps `state` as before.
    func testAScheduledTafReadsWorkingOnlyWhileARunIsOpen() throws {
        func taf(_ work: String) throws -> Taf {
            let json = #"""
            {"id":"taf-4","name":"Digest","job":"digest","kiff_agent":"digest-k1","status":"active","next_run":null,"last_run":null,
             "color":1,"state":"working","waiting":0,\#(work)
             "card":{"ids":["m1"],"active":true,"expires":null,"tools":[],"rules":[],"used":{},"usage_unknown":[]}}
            """#
            return KIFFMapping.taf(try KIFFClient.decoder.decode(TafsCloud.HomeTaf.self, from: Data(json.utf8)), id: UUID(), owner: "You")
        }
        let between = try taf(#""work":{"status":"idle","line":"Next run Thu 19:00"},"#)
        XCTAssertEqual(between.state, .idle)
        XCTAssertEqual(between.now, "Next run Thu 19:00")
        XCTAssertEqual(try taf(#""work":{"status":"working","line":"Running now"},"#).state, .working)
        XCTAssertEqual(try taf("").state, .working, "no work: as before")
        XCTAssertEqual(try taf(#""work":"busy","#).state, .working, "a work that doesn't read: as before")
        XCTAssertFalse(KIFFMapping.betweenRuns(nil))
        XCTAssertTrue(KIFFMapping.betweenRuns(TafsCloud.TafWork.Summary(status: "idle")))
    }
}

/// Each signed request carries its own time (kiff/tafs#245): two in the same second were the
/// same message, and planque or KIFF refused the second as already made.
final class SigningTimeTests: XCTestCase {
    func testTwoRequestsInTheSameMillisecondGetDifferentTimes() {
        let now = Date(timeIntervalSince1970: 2_000_000_000.123)
        let a = SigningTime.next(now: now)
        let b = SigningTime.next(now: now)
        XCTAssertNotEqual(a, b)
        XCTAssertLessThan(a, b, "later, so the order is kept")
    }

    func testItIsRFC3339WithMilliseconds() {
        let t = SigningTime.next(now: Date(timeIntervalSince1970: 2_100_000_000.5))
        XCTAssertNotNil(t.range(of: #"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$"#, options: .regularExpression), t)
    }
}
