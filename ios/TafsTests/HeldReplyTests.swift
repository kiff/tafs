import XCTest
@testable import Tafs

/// What a taf's doors hold for the owner before anything goes to someone outside (docs/doors.md, "Answering someone
/// outside"), on the iPhone as on Android: a held reply's exact text, sent only signed over its hash; a writer the taf
/// couldn't answer, answered in the owner's own words or ignored. Every word is tafs cloud's.
@MainActor
final class HeldReplyTests: XCTestCase {
    private static let text = "Hi Ben, your refund of 12.50 EUR is on its way."
    private static let hash = "6abe6b5b2ee59bb46488cab121e1b1ffeb6b9080088e170b6898be6d772e31b1"
    private static let words = #""words":{"line":"Rae wrote a reply to Ben: it waits for you to send it.","send":"Send","discard":"Don't send","prompt":"Send this reply to Ben","changed":"The reply changed since you read it, so nothing was sent."}"#
    private static let cantWords = #""words":{"line":"Rae can't do what Léa asked: the app it needs isn't connected.","connect":"Connect an app","reply":"Answer them yourself","ignore":"Ignore","prompt":"Send your answer to Léa","changed":"Nothing was sent."}"#

    private static var doorsJSON: String {
        #"{"doors":[],"apps":[],"knocks":[],"replies":["#
        + #"{"run":"run_1","door":"email","to":"Ben","subject":"Refund 4471","text":"\#(text)","at":"2026-11-29T05:00:00Z","text_sha256":"\#(hash)",\#(words)},"#
        + #"{"run":"run_bare","door":"email","to":"Ben","text":"No words","at":"2026-11-29T05:01:00Z","text_sha256":"x"}"#
        + #"],"unanswered":["#
        + #"{"run":"run_2","door":"email","to":"Léa","subject":"Invoice","at":"2026-11-29T05:02:00Z","cant_do":"no_app",\#(cantWords)},"#
        + #"{"run":"run_odd","door":"email","to":"Léa","at":"2026-11-29T05:03:00Z","cant_do":"other"}"#
        + #"]}"#
    }

    private func stubbedCloud() -> TafsCloud {
        StubProtocol.responses = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        return TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: URLSession(configuration: config))
    }

    private func sent(_ path: String) -> URLRequest? {
        StubProtocol.sent.last { $0.httpMethod == "POST" && $0.url?.path == path }
    }

    func testSendAndReplyNeedWordsThatShowSomething() throws {
        func reply(_ send: String, _ prompt: String) throws -> TafsCloud.HeldReply.Words {
            try JSONDecoder().decode(TafsCloud.HeldReply.Words.self, from: Data(#"{"line":"l","send":"\#(send)","discard":"d","prompt":"\#(prompt)","changed":"c"}"#.utf8))
        }
        XCTAssertTrue(try reply("Send", "Send this reply to Ben").signable)
        XCTAssertFalse(try reply("Send", #"\u200b"#).signable, "a prompt that draws nothing: nothing is signed under it")
        XCTAssertFalse(try reply(#"\u2060"#, "Send this reply to Ben").signable, "a Send that draws nothing isn't drawn")
        func writer(_ label: String, _ prompt: String) throws -> TafsCloud.Unanswered.Words {
            try JSONDecoder().decode(TafsCloud.Unanswered.Words.self, from: Data(#"{"line":"l","reply":"\#(label)","ignore":"i","prompt":"\#(prompt)","changed":"c"}"#.utf8))
        }
        XCTAssertTrue(try writer("Answer them yourself", "Send your answer to Léa").signable)
        XCTAssertFalse(try writer("Answer them yourself", #"\ufeff"#).signable)
        XCTAssertFalse(try writer(#"\u200b"#, "Send your answer to Léa").signable)
    }

    func testTheDoorsReadGivesHeldRepliesAndWritersOneAtATime() throws {
        let r = try KIFFClient.decoder.decode(TafsCloud.Doors.self, from: Data(Self.doorsJSON.utf8))
        XCTAssertEqual(r.replies.map(\.run), ["run_1"], "a reply without its words isn't drawn, and never hides the others")
        XCTAssertEqual(r.replies.first?.text, Self.text)
        XCTAssertEqual(r.replies.first?.textSHA256, Self.hash)
        XCTAssertEqual(r.replies.first?.words.prompt, "Send this reply to Ben")
        XCTAssertEqual(r.unanswered.map(\.run), ["run_2"])
        XCTAssertEqual(r.unanswered.first?.cantDo, "no_app")
        XCTAssertEqual(r.unanswered.first?.words.connect, "Connect an app")
        XCTAssertNil(r.unanswered.first?.words.setup)
    }

    /// Why a reply waits, in tafs cloud's words, is read with it and drawn before Send: each line with no direction
    /// character, blank or odd entries left out, and a malformed list never loses the reply.
    func testAHeldReplyCarriesWhyItWaits() throws {
        func reply(_ concerns: String) throws -> TafsCloud.HeldReply? {
            let json = #"{"doors":[],"apps":[],"knocks":[],"replies":[{"run":"run_1","door":"email","to":"Ben","text":"\#(Self.text)","at":"2026-11-29T05:00:00Z","text_sha256":"\#(Self.hash)",\#(Self.words)\#(concerns)}]}"#
            return try KIFFClient.decoder.decode(TafsCloud.Doors.self, from: Data(json.utf8)).replies.first
        }
        let held = try XCTUnwrap(reply(#","concerns":["it links a site this door doesn't allow (kiff-login.example)","\u202eevil\u2066 host"," ",7]"#))
        XCTAssertEqual(held.concerns, ["it links a site this door doesn't allow (kiff-login.example)", "evil host"])
        XCTAssertTrue(held.concernsUnread, "a blank entry and a number were sent as reasons: the card says one couldn't be read")
        let plain = try XCTUnwrap(reply(""))
        XCTAssertEqual(plain.concerns, [], "held because the door holds every reply: no reason")
        XCTAssertFalse(plain.concernsUnread)
        let none = try XCTUnwrap(reply(#","concerns":[]"#))
        XCTAssertFalse(none.concernsUnread)
        let read = try XCTUnwrap(reply(#","concerns":["it links a site this door doesn't allow (kiff-login.example)"]"#))
        XCTAssertFalse(read.concernsUnread)
        let odd = try XCTUnwrap(reply(#","concerns":"kiff-login.example""#), "a malformed list never hides the reply")
        XCTAssertEqual(odd.concerns, [])
        XCTAssertTrue(odd.concernsUnread, "reasons that couldn't be read never look like none")
        XCTAssertEqual(odd.text, Self.text)
    }

    func testHashesAndBodiesAreTheExactBytesSigned() {
        XCTAssertEqual(TafsCloud.textSHA256(Self.text), Self.hash)
        XCTAssertEqual(String(decoding: TafsCloud.sendReplyBody(textSHA256: Self.hash), as: UTF8.self),
                       #"{"action":"send","text_sha256":"\#(Self.hash)"}"#)
        // The owner's text as typed: an accent and a trailing space kept, hashed as is.
        let own = "Merci Léa, c'est réglé. "
        XCTAssertEqual(String(decoding: TafsCloud.answerBody(text: own), as: UTF8.self),
                       #"{"action":"send","text":"Merci Léa, c'est réglé. ","text_sha256":"3eca76d013de55acd4ed0387920be6d05d9db7c8e797394228c1700122df10d8"}"#)
        XCTAssertEqual(String(decoding: TafsCloud.discardReplyBody, as: UTF8.self), #"{"action":"discard"}"#)
    }

    func testSendIsSignedOverExactlyTheActionAndTheHashBehindTafsCloudsPrompt() async throws {
        let cloud = stubbedCloud()
        var signed: [(String, String, String, String)] = []
        let model = DoorsModel(cloud: cloud, tafID: "taf_r", sign: { method, path, body, reason in
            signed.append((method, path, String(decoding: body, as: UTF8.self), reason)); return "t=1,v1=sig"
        })
        StubProtocol.responses["GET /v1/tafs/taf_r/doors"] = (200, Self.doorsJSON)
        StubProtocol.responses["POST /v1/tafs/taf_r/doors/replies/run_1"] = (200, #"{"state":"sent"}"#)
        await model.load()
        let reply = try XCTUnwrap(model.replies.first)
        let went = await model.send(reply)
        XCTAssertTrue(went)
        let request = try XCTUnwrap(sent("/v1/tafs/taf_r/doors/replies/run_1"))
        XCTAssertEqual(request.value(forHTTPHeaderField: "KIFF-Device-Signature"), "t=1,v1=sig")
        XCTAssertEqual(String(decoding: request.httpBody ?? Data(), as: UTF8.self), #"{"action":"send","text_sha256":"\#(Self.hash)"}"#)
        XCTAssertEqual(signed.first?.0, "POST")
        XCTAssertEqual(signed.first?.1, "/v1/tafs/taf_r/doors/replies/run_1")
        XCTAssertEqual(signed.first?.2, #"{"action":"send","text_sha256":"\#(Self.hash)"}"#)
        XCTAssertEqual(signed.first?.3, "Send this reply to Ben", "Face ID shows tafs cloud's prompt")
        XCTAssertTrue(model.replies.isEmpty)
    }

    func testATextThatDoesntMatchItsHashAsksNothingAndIsReadAgain() async throws {
        let cloud = stubbedCloud()
        var asked = false
        let model = DoorsModel(cloud: cloud, tafID: "taf_r", sign: { _, _, _, _ in asked = true; return "t=1,v1=sig" })
        StubProtocol.responses["GET /v1/tafs/taf_r/doors"] = (200, Self.doorsJSON.replacingOccurrences(of: Self.hash, with: String(repeating: "0", count: 64)))
        await model.load()
        let reply = try XCTUnwrap(model.replies.first)
        let went = await model.send(reply)
        XCTAssertFalse(went)
        XCTAssertFalse(asked, "Face ID isn't even asked")
        XCTAssertNil(sent("/v1/tafs/taf_r/doors/replies/run_1"))
        XCTAssertEqual(model.error, "The reply changed since you read it, so nothing was sent.")
    }

    func testAReplyThatChangedIsReadAgainAndSaysSo() async throws {
        let cloud = stubbedCloud()
        let model = DoorsModel(cloud: cloud, tafID: "taf_r", sign: { _, _, _, _ in "t=1,v1=sig" })
        StubProtocol.responses["GET /v1/tafs/taf_r/doors"] = (200, Self.doorsJSON)
        StubProtocol.responses["POST /v1/tafs/taf_r/doors/replies/run_1"] = (409, #"{"error":"changed","code":"reply_changed","words":"It changed: nothing was sent."}"#)
        await model.load()
        let went = await model.send(try XCTUnwrap(model.replies.first))
        XCTAssertFalse(went)
        XCTAssertEqual(model.error, "It changed: nothing was sent.")
        XCTAssertEqual(model.replies.map(\.run), ["run_1"], "read again, still there")
    }

    func testClosingFaceIDSendsNothing() async throws {
        let cloud = stubbedCloud()
        let model = DoorsModel(cloud: cloud, tafID: "taf_r", sign: { _, _, _, _ in throw CancellationError() })
        StubProtocol.responses["GET /v1/tafs/taf_r/doors"] = (200, Self.doorsJSON)
        await model.load()
        let went = await model.send(try XCTUnwrap(model.replies.first))
        XCTAssertFalse(went)
        XCTAssertNil(sent("/v1/tafs/taf_r/doors/replies/run_1"))
        XCTAssertEqual(model.replies.count, 1)
    }

    func testDontSendAndIgnoreSignNothing() async throws {
        let cloud = stubbedCloud()
        var asked = false
        let model = DoorsModel(cloud: cloud, tafID: "taf_r", sign: { _, _, _, _ in asked = true; return "t=1,v1=sig" })
        StubProtocol.responses["GET /v1/tafs/taf_r/doors"] = (200, Self.doorsJSON)
        StubProtocol.responses["POST /v1/tafs/taf_r/doors/replies/run_1"] = (200, #"{"state":"not_sent"}"#)
        StubProtocol.responses["POST /v1/tafs/taf_r/doors/replies/run_2"] = (200, #"{"state":"not_sent"}"#)
        await model.load()
        await model.discard(try XCTUnwrap(model.replies.first))
        await model.ignore(try XCTUnwrap(model.unanswered.first))
        XCTAssertFalse(asked)
        for run in ["run_1", "run_2"] {
            let r = try XCTUnwrap(sent("/v1/tafs/taf_r/doors/replies/\(run)"))
            XCTAssertNil(r.value(forHTTPHeaderField: "KIFF-Device-Signature"))
            XCTAssertEqual(String(decoding: r.httpBody ?? Data(), as: UTF8.self), #"{"action":"discard"}"#)
        }
        XCTAssertTrue(model.replies.isEmpty && model.unanswered.isEmpty)
    }

    func testAnswerThemYourselfSignsTheTextAsTypedAndABlankAnswerSendsNothing() async throws {
        let cloud = stubbedCloud()
        var signed: [String] = []
        let model = DoorsModel(cloud: cloud, tafID: "taf_r", sign: { _, _, body, reason in
            signed.append(String(decoding: body, as: UTF8.self) + "|" + reason); return "t=1,v1=sig"
        })
        StubProtocol.responses["GET /v1/tafs/taf_r/doors"] = (200, Self.doorsJSON)
        StubProtocol.responses["POST /v1/tafs/taf_r/doors/replies/run_2"] = (200, #"{"state":"sent"}"#)
        await model.load()
        let writer = try XCTUnwrap(model.unanswered.first)
        let blank = await model.answer(writer, text: "   ")
        XCTAssertFalse(blank)
        XCTAssertTrue(signed.isEmpty, "a blank answer sends nothing")
        let own = "Merci Léa, c'est réglé. "
        let went = await model.answer(writer, text: own)
        XCTAssertTrue(went)
        let body = #"{"action":"send","text":"Merci Léa, c'est réglé. ","text_sha256":"3eca76d013de55acd4ed0387920be6d05d9db7c8e797394228c1700122df10d8"}"#
        XCTAssertEqual(signed, [body + "|Send your answer to Léa"])
        XCTAssertEqual(String(decoding: sent("/v1/tafs/taf_r/doors/replies/run_2")?.httpBody ?? Data(), as: UTF8.self), body)
        XCTAssertTrue(model.unanswered.isEmpty)
    }

    func testARefusedAnswerKeepsTheWriter() async throws {
        let cloud = stubbedCloud()
        let model = DoorsModel(cloud: cloud, tafID: "taf_r", sign: { _, _, _, _ in "t=1,v1=sig" })
        StubProtocol.responses["GET /v1/tafs/taf_r/doors"] = (200, Self.doorsJSON)
        StubProtocol.responses["POST /v1/tafs/taf_r/doors/replies/run_2"] = (400, #"{"error":"text is your own answer, at most 4000 characters"}"#)
        await model.load()
        let went = await model.answer(try XCTUnwrap(model.unanswered.first), text: "ok")
        XCTAssertFalse(went)
        XCTAssertEqual(model.unanswered.map(\.run), ["run_2"])
        XCTAssertNotNil(model.error)
    }

    /// Home's door lights give the count, and Needs you the newest reply's line.
    func testHomesDoorLightGivesTheCountAndTheLine() throws {
        let light = try JSONDecoder().decode(DoorLight.self, from: Data(#"{"app":"email","open":true,"knocks":0,"replies":2,"reply_line":"Rae wrote a reply to Ben."}"#.utf8))
        XCTAssertEqual(light.replies, 2)
        let taf = Taf(name: "Rae", job: "custom", tools: [], colorIndex: 0, card: Card(rules: [], issuedBy: "You"), doors: [light])
        XCTAssertEqual(taf.heldReplyLine, "Rae wrote a reply to Ben.")
        XCTAssertNil(Taf(name: "Rae", job: "custom", tools: [], colorIndex: 0, card: Card(rules: [], issuedBy: "You"), doors: [DoorLight(app: "email", open: true)]).heldReplyLine)
    }

    /// Needs you lists a taf for a held reply, never for a knock alone (a knock waits on nothing of the owner's), and its Set
    /// aside is drawn only with tafs cloud's run and words: the newest held reply's, sent unsigned as `set_aside`.
    func testNeedsYouListsHeldRepliesNotKnocksAndSetsTheNewestAside() throws {
        func taf(_ lights: [DoorLight]) -> Taf {
            Taf(name: "Rae", job: "custom", tools: [], colorIndex: 0, card: Card(rules: [], issuedBy: "You"), doors: lights)
        }
        let knockOnly = try JSONDecoder().decode(DoorLight.self, from: Data(#"{"app":"email","open":true,"knocks":3}"#.utf8))
        XCTAssertFalse(taf([knockOnly]).waitsInNeedsYou, "a knock alone isn't listed")
        XCTAssertNil(taf([knockOnly]).heldReplyAside)
        let older = try JSONDecoder().decode(DoorLight.self, from: Data(#"{"app":"email","open":true,"replies":1,"reply_line":"Rae wrote to Ben.","reply_run":"run_1","reply_set_aside":"Set aside"}"#.utf8))
        let newer = try JSONDecoder().decode(DoorLight.self, from: Data(#"{"app":"slack","open":true,"knocks":2,"replies":1,"reply_line":"Rae wrote to Ana.","reply_run":"run_2","reply_set_aside":"Not now"}"#.utf8))
        let both = taf([older, newer])
        XCTAssertTrue(both.waitsInNeedsYou)
        XCTAssertEqual(both.heldReplyAside?.run, "run_2", "the newest held reply")
        XCTAssertEqual(both.heldReplyAside?.words, "Not now", "in tafs cloud's words")
        // Without its words, or with blank ones, no Set aside is drawn: the row still opens the taf.
        let unworded = try JSONDecoder().decode(DoorLight.self, from: Data(#"{"app":"email","open":true,"replies":1,"reply_line":"Rae wrote to Ben.","reply_run":"run_1","reply_set_aside":"  "}"#.utf8))
        XCTAssertTrue(taf([unworded]).waitsInNeedsYou)
        XCTAssertNil(taf([unworded]).heldReplyAside)
        XCTAssertEqual(String(decoding: TafsCloud.setAsideReplyBody, as: UTF8.self), #"{"action":"set_aside"}"#)
    }

    /// While tafs cloud keeps cases, a held reply, a writer it couldn't answer and a knock each name their case (`case`). The
    /// cases are read with the doors, and one on a drawn case is drawn only on its thread, on every screen (the chat, the door,
    /// Activity); the lists stay whole, so an item whose case leaves the list shows again at once. One whose case isn't drawn,
    /// or that names none, stays (contracts/doors-covered.json's shape).
    func testAnItemOnADrawnCaseIsDrawnOnlyOnItsThread() async throws {
        let cloud = stubbedCloud()
        let model = DoorsModel(cloud: cloud, tafID: "taf_r")
        let knock = #"{"id":"k1","door":"email","app":"email","from":"ana@northwind.example","name":"Ana Lima","proof":"pass","subject":"Refund","text":"Hi","at":"2026-12-06T10:00:00Z","state":"open","case":"c-ana"}"#
        let other = #"{"id":"k2","door":"email","app":"email","from":"bo@example.com","proof":"pass","text":"Hi","at":"2026-12-06T10:01:00Z","state":"open","case":"c-not-listed"}"#
        StubProtocol.responses["GET /v1/tafs/taf_r/doors"] = (200, #"{"doors":[],"apps":[],"knocks":[\#(knock),\#(other)],"replies":[{"run":"run2","door":"email","to":"Ben","subject":"Order 4471","text":"\#(Self.text)","at":"2026-12-06T10:00:00Z","text_sha256":"\#(Self.hash)",\#(Self.words),"case":"c-ben"}],"unanswered":[{"run":"run4","door":"email","to":"Ben","subject":"Order 4471","at":"2026-12-06T10:00:00Z","cant_do":"no_app",\#(Self.cantWords),"case":"c-ben-2"},{"run":"run5","door":"email","to":"Cy","at":"2026-12-06T10:00:00Z","cant_do":"no_app",\#(Self.cantWords)}]}"#)
        let row = { (id: String) in #"{"id":"\#(id)","door":"email","from":"a@b.example","status":"waiting_on_you","at":"2026-12-06T10:00:00.000Z","messages":1,"actions":[]}"# }
        StubProtocol.responses["GET /v1/tafs/taf_r/cases"] = (200, #"{"cases":[\#(row("c-ana")),\#(row("c-ben")),\#(row("c-ben-2"))]}"#)
        // The cases are read with the doors: every screen leaves the covered items out from the first draw.
        await model.load()
        XCTAssertEqual(model.knocks.map(\.id), ["k1", "k2"], "the lists stay whole")
        XCTAssertEqual(model.openKnocks.map(\.id), ["k2"], "the knock on a drawn case is on its thread, not the chat or the door")
        XCTAssertEqual(model.shownReplies.map(\.run), [], "the held reply is on its thread")
        XCTAssertEqual(model.shownUnanswered.map(\.run), ["run5"], "a writer naming no case stays")
        // A case that leaves the list: its items show again at the next draw.
        StubProtocol.responses["GET /v1/tafs/taf_r/cases"] = (200, #"{"cases":[\#(row("c-ben"))]}"#)
        await model.loadCases()
        XCTAssertEqual(model.openKnocks.map(\.id), ["k1", "k2"])
    }
}
