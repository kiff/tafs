import XCTest
@testable import Tafs

/// The email door's two answer settings (design/door-switches-apple-mockup): read only when whole and only on an email
/// door that proves who writes; turning on is signed over the exact PATCH in tafs cloud's words, turning off isn't, and
/// the switch shows the door as tafs cloud last answered, a refusal included.
@MainActor
final class DoorAnswerSettingsTests: XCTestCase {
    private let sheet = #"{"title":"Answers any proven address","sections":[{"heading":"What it does","text":"Mail from someone you haven't paired can start Refunds."}]}"#

    private func doorJSON(proven: Bool = false, replies: String = "ask", words: String? = nil, proof: String = "proven", kind: String = "email") -> String {
        let w = words ?? #"{"state":"Open","tap":"Tap","settings":"Below","proven_senders":{"title":"Answers any proven address","line":"Mail from someone you haven't paired runs the taf.","on_prompt":"Let this taf answer anyone whose address is proven","sheet":\#(sheet)},"replies":{"title":"Sends its replies by itself","line":"Replies to your paired senders go out.","on_prompt":"Let this taf send its replies by itself"}}"#
        return #"{"id":"door_e","app":"email","kind":"\#(kind)","label":"Email","open":true,"address":"refunds@tafs.example","proof":"\#(proof)","how":"","keys":[],"today":0,"limit":20,"resting":false,"proven_senders":\#(proven),"replies":"\#(replies)","words":\#(w)}"#
    }

    private func door(_ json: String) throws -> TafsCloud.Door { try KIFFClient.decoder.decode(TafsCloud.Door.self, from: Data(json.utf8)) }

    private func stubbedCloud() -> TafsCloud {
        StubProtocol.responses = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        return TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: URLSession(configuration: config))
    }

    func testPairSomeonesSheetIsReadWholeOrNotAtAllAndTheDoorStillReads() throws {
        let pair = #"{"title":"Pair someone","sections":[{"heading":"What it does","text":"Their mail starts Refunds."},{"heading":"What could go wrong","text":"A paired address can send work."}]}"#
        let words = #"{"state":"Open","tap":"Tap","settings":"Below","pair_sheet":\#(pair)}"#
        let d = try door(doorJSON(words: words))
        XCTAssertEqual(d.words?.pairSheet?.title, "Pair someone")
        XCTAssertEqual(d.words?.pairSheet?.sections.map(\.heading), ["What it does", "What could go wrong"])
        XCTAssertNil(try door(doorJSON(words: #"{"state":"Open","tap":"Tap","settings":"Below"}"#)).words?.pairSheet,
                     "no sheet served: no ⓘ, never the app's own words")
        for half in [#"{"title":"Pair someone","sections":[]}"#, #"{"sections":[{"heading":"What it does","text":"x"}]}"#, #""nope""#] {
            let h = try door(doorJSON(words: #"{"state":"Open","tap":"Tap","settings":"Below","pair_sheet":\#(half)}"#))
            XCTAssertNil(h.words?.pairSheet, half)
            XCTAssertEqual(h.words?.state, "Open", "a sheet that isn't whole never stops the door's words being read")
        }
    }

    func testTheSettingsAndTheirWordsAreReadWholeOrNotAtAll() throws {
        let d = try door(doorJSON(proven: true, replies: "auto"))
        XCTAssertTrue(d.hasAnswerSettings)
        XCTAssertEqual(d.provenSenders, true)
        XCTAssertEqual(d.replies, "auto")
        XCTAssertEqual(d.words?.provenSenders?.whole, true)
        XCTAssertEqual(d.words?.provenSenders?.sheet?.title, "Answers any proven address")
        XCTAssertNil(d.words?.replies?.sheet)
        let half = try door(doorJSON(words: #"{"state":"Open","tap":"Tap","settings":"Below","proven_senders":{"title":"Answers any proven address","line":"x"},"replies":"nope"}"#))
        XCTAssertEqual(half.words?.provenSenders?.whole, false, "no on_prompt: the switch isn't drawn")
        XCTAssertEqual(half.words?.replies?.whole, false, "words of another shape are none, and the door still reads")
        let unseen = try door(doorJSON(words: #"{"state":"Open","tap":"Tap","settings":"Below","proven_senders":{"title":"Answers any proven address","line":"x","on_prompt":"\u200b"}}"#))
        XCTAssertEqual(unseen.words?.provenSenders?.whole, false, "an on_prompt that draws nothing: the switch isn't drawn")
        XCTAssertFalse(try door(doorJSON(proof: "none")).hasAnswerSettings)
        XCTAssertFalse(try door(doorJSON(kind: "slack")).hasAnswerSettings)
    }

    func testTheBodyIsOnlyWhatChangesInAndroidsOrderAndOnlyOnWidens() {
        XCTAssertEqual(String(decoding: TafsCloud.doorAnswersBody(provenSenders: true), as: UTF8.self), #"{"proven_senders":true}"#)
        XCTAssertEqual(String(decoding: TafsCloud.doorAnswersBody(replies: "auto"), as: UTF8.self), #"{"replies":"auto"}"#)
        XCTAssertEqual(String(decoding: TafsCloud.doorAnswersBody(replies: "ask", provenSenders: false), as: UTF8.self), #"{"replies":"ask","proven_senders":false}"#)
        XCTAssertEqual(String(decoding: TafsCloud.doorAnswersBody(replies: "anything"), as: UTF8.self), #"{"replies":"ask"}"#, "only auto widens")
        XCTAssertTrue(TafsCloud.doorAnswersWiden(replies: nil, provenSenders: true))
        XCTAssertTrue(TafsCloud.doorAnswersWiden(replies: "auto", provenSenders: nil))
        XCTAssertFalse(TafsCloud.doorAnswersWiden(replies: "ask", provenSenders: false))
    }

    func testOnIsSignedOverTheExactPatchAndOffIsNot() async throws {
        let cloud = stubbedCloud()
        var signed: [(String, String, String, String)] = []
        let model = DoorsModel(cloud: cloud, tafID: "taf_r", sign: { method, path, body, reason in
            signed.append((method, path, String(decoding: body, as: UTF8.self), reason))
            return "t=1,v1=sig,d=dev_1"
        })
        let off = try door(doorJSON())
        StubProtocol.responses["PATCH /v1/tafs/taf_r/doors/door_e"] = (200, #"{"door":\#(doorJSON(proven: true))}"#)
        await model.setAnswers(off, provenSenders: true, reason: "Let this taf answer anyone whose address is proven")
        XCTAssertEqual(signed.count, 1)
        XCTAssertEqual(signed.first?.0, "PATCH")
        XCTAssertEqual(signed.first?.1, "/v1/tafs/taf_r/doors/door_e")
        XCTAssertEqual(signed.first?.2, #"{"proven_senders":true}"#)
        XCTAssertEqual(signed.first?.3, "Let this taf answer anyone whose address is proven")
        let sent = try XCTUnwrap(StubProtocol.sent.last { $0.httpMethod == "PATCH" })
        XCTAssertEqual(sent.value(forHTTPHeaderField: "KIFF-Device-Signature"), "t=1,v1=sig,d=dev_1")
        XCTAssertEqual(model.doors.first?.provenSenders, true, "the switch shows tafs cloud's answer")

        StubProtocol.sent = []
        StubProtocol.responses["PATCH /v1/tafs/taf_r/doors/door_e"] = (200, #"{"door":\#(doorJSON(proven: false))}"#)
        await model.setAnswers(try door(doorJSON(proven: true)), provenSenders: false, reason: "x")
        XCTAssertEqual(signed.count, 1, "off is never signed")
        XCTAssertNil(StubProtocol.sent.last { $0.httpMethod == "PATCH" }?.value(forHTTPHeaderField: "KIFF-Device-Signature"))
    }

    func testTheSwitchesAreBusyWhileFaceIDAsksSoASecondTapStartsNothing() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["PATCH /v1/tafs/taf_r/doors/door_e"] = (200, #"{"door":\#(doorJSON(proven: true))}"#)
        var model: DoorsModel!
        var busyWhileAsking: Bool?
        var asked = 0
        model = DoorsModel(cloud: cloud, tafID: "taf_r", sign: { _, _, _, _ in
            asked += 1
            busyWhileAsking = model.busy
            await model.setAnswers(try self.door(self.doorJSON()), provenSenders: true, reason: "second tap")
            return "sig"
        })
        await model.setAnswers(try door(doorJSON()), provenSenders: true, reason: "x")
        XCTAssertEqual(busyWhileAsking, true)
        XCTAssertEqual(asked, 1, "the second tap, while Face ID asks, starts no second prompt")
        XCTAssertFalse(model.busy)
    }

    func testARefusalOrACancelLeavesTheSwitchAsTafsCloudLastAnswered() async throws {
        let cloud = stubbedCloud()
        let off = try door(doorJSON())
        StubProtocol.responses["GET /v1/tafs/taf_r/doors"] = (200, #"{"doors":[\#(doorJSON())],"apps":[],"knocks":[]}"#)
        StubProtocol.responses["PATCH /v1/tafs/taf_r/doors/door_e"] = (403, #"{"error":"not allowed","words":"Only the taf's managers can change this."}"#)
        let model = DoorsModel(cloud: cloud, tafID: "taf_r", sign: { _, _, _, _ in "sig" })
        await model.load()
        await model.setAnswers(off, provenSenders: true, reason: "x")
        XCTAssertEqual(model.doors.first?.provenSenders, false, "refused: the door tafs cloud answers stays")
        XCTAssertNotNil(model.error)

        StubProtocol.sent = []
        let cancelled = DoorsModel(cloud: cloud, tafID: "taf_r", sign: { _, _, _, _ in throw CancellationError() })
        await cancelled.load()
        await cancelled.setAnswers(off, provenSenders: true, reason: "x")
        XCTAssertNil(StubProtocol.sent.last { $0.httpMethod == "PATCH" }, "a cancelled Face ID sends nothing")
        XCTAssertEqual(cancelled.doors.first?.provenSenders, false)

        let unsigned = DoorsModel(cloud: cloud, tafID: "taf_r")
        await unsigned.setAnswers(off, provenSenders: true, reason: "x")
        XCTAssertNil(StubProtocol.sent.last { $0.httpMethod == "PATCH" }, "without a signer, a widening is never sent")
    }
}
