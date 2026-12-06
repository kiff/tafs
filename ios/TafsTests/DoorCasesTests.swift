import XCTest
@testable import Tafs

/// A door's cases (`contracts/door-case.json`, written by tafs cloud's own tests): read as tafs cloud serves them, with
/// the only buttons the screen draws coming from `actions`, the signed ones marked by tafs cloud, and every text's hash
/// the same bytes tafs cloud names, a trailing space and CRLF included.
@MainActor
final class DoorCasesTests: XCTestCase {
    private struct Contract: Decodable {
        struct Answer: Decodable {
            struct Row: Decodable {
                let text: String
                let textSHA256: String
                enum CodingKeys: String, CodingKey { case text, textSHA256 = "text_sha256" }
            }
            let `case`: TafsCloud.DoorCase
            let textSHA256: [Row]
            enum CodingKeys: String, CodingKey { case `case`, textSHA256 = "text_sha256" }
        }
        let answer: Answer
    }

    private func contract() throws -> Contract {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("contracts/door-case.json")
        return try KIFFClient.decoder.decode(Contract.self, from: Data(contentsOf: url))
    }

    func testACaseIsReadAsTafsCloudServesIt() throws {
        let c = try contract().answer.case
        XCTAssertEqual(c.status, "waiting_on_you")
        XCTAssertEqual(c.who, "Ben")
        XCTAssertEqual(c.proposal?.kind, "draft")
        XCTAssertEqual(c.proposal?.reason?.label, "Note from Refunds")
        XCTAssertEqual(c.proposal?.draft?.to, c.from, "a draft goes to the thread's sender only")
        XCTAssertEqual(c.messages.first?.dir, "in")
        XCTAssertEqual(c.actions.map(\.id), ["send", "edit", "reply_myself", "close"])
        XCTAssertEqual(c.actions.filter(\.isSigned).map(\.id), ["send", "reply_myself"], "the signed ones are tafs cloud's marks")
        XCTAssertFalse((c.actions.first?.prompt ?? "").isEmpty, "a signed action carries tafs cloud's prompt")
    }

    /// The draft's hash, and every row of the vector's, are the exact UTF-8 bytes: no trimming, no line-ending change.
    func testEveryTextHashesToTheBytesTafsCloudNames() throws {
        let answer = try contract().answer
        let draft = try XCTUnwrap(answer.case.proposal?.draft)
        XCTAssertEqual(TafsCloud.textSHA256(draft.text), draft.textSHA256)
        for row in answer.textSHA256 { XCTAssertEqual(TafsCloud.textSHA256(row.text), row.textSHA256, row.text.debugDescription) }
    }

    func testAnActionsBodyIsTheExactBytesSent() {
        let send = String(decoding: TafsCloud.caseActionBody(action: "send", textSHA256: "ab"), as: UTF8.self)
        XCTAssertEqual(send, #"{"action":"send","text_sha256":"ab"}"#)
        let own = String(decoding: TafsCloud.caseActionBody(action: "reply_myself", text: "Thanks", textSHA256: TafsCloud.textSHA256("Thanks")), as: UTF8.self)
        XCTAssertTrue(own.hasPrefix(#"{"action":"reply_myself","text":"Thanks","text_sha256":""#), own)
        XCTAssertEqual(String(decoding: TafsCloud.caseActionBody(action: "close"), as: UTF8.self), #"{"action":"close"}"#)
        XCTAssertEqual(String(decoding: TafsCloud.caseActionBody(action: "do_it", say: "Refund it"), as: UTF8.self), #"{"action":"do_it","say":"Refund it"}"#)
    }

    /// Send and Reply myself are signed whatever the mark says, so a send never goes unsigned.
    func testSendAndReplyMyselfAreAlwaysSigned() {
        XCTAssertTrue(TafsCloud.DoorCase.Action(id: "send", label: "Send").isSigned)
        XCTAssertTrue(TafsCloud.DoorCase.Action(id: "reply_myself", label: "Reply myself", signed: false).isSigned)
        XCTAssertFalse(TafsCloud.DoorCase.Action(id: "close", label: "Close").isSigned)
    }

    /// One case is served bare, not wrapped.
    func testOneCaseIsReadBare() throws {
        let c = try KIFFClient.decoder.decode(TafsCloud.DoorCase.self, from: Data(#"{"id":"c1","door":"email","from":"a@b.example","status":"handled","at":"2026-10-24T09:00:00.000Z","messages":[],"actions":[]}"#.utf8))
        XCTAssertEqual(c.id, "c1")
    }

    /// The list reads whole: one case that doesn't read fails the read, so the screen says it wasn't read rather than drop it.
    func testACaseThatDoesntReadFailsTheList() throws {
        XCTAssertThrowsError(try KIFFClient.decoder.decode(TafsCloud.DoorCases.self, from: Data(#"{"cases":[{"id":"c1","door":"email","from":"a@b.example","status":"handled","at":"2026-10-24T09:00:00.000Z","messages":[],"actions":[]},{"id":"bad"}]}"#.utf8)))
        XCTAssertEqual(try KIFFClient.decoder.decode(TafsCloud.DoorCases.self, from: Data(#"{"cases":[]}"#.utf8)).cases, [])
    }

    /// Send of the draft as drawn is offered and signed only when this device's hash of the text is tafs cloud's.
    func testSendIsOnlyForADraftDrawnAsServed() throws {
        let draft = try XCTUnwrap(try contract().answer.case.proposal?.draft)
        XCTAssertTrue(draft.drawnAsServed)
        XCTAssertNotNil(TafsCloud.sendDraftBody(draft))
        let changed = TafsCloud.DoorCase.Draft(to: draft.to, subject: draft.subject, text: draft.text + " ", textSHA256: draft.textSHA256)
        XCTAssertFalse(changed.drawnAsServed)
        XCTAssertNil(TafsCloud.sendDraftBody(changed), "nothing is signed for a text that isn't the one held")
    }

    /// The reason is drawn only as the taf's, with a label and a text; each text tafs cloud serves (`door-case-reason.json`)
    /// is one plain line, drawn as given.
    func testTheReasonIsDrawnOnlyAsTheTafsAndAsServed() throws {
        typealias Reason = TafsCloud.DoorCase.Reason
        XCTAssertTrue(Reason(by: "taf", label: "Note from Refunds", text: "Charged twice.").shown)
        XCTAssertFalse(Reason(by: "someone", label: "Note", text: "Hi").shown)
        XCTAssertFalse(Reason(by: "taf", label: " ", text: "Hi").shown)
        XCTAssertFalse(Reason(by: "taf", label: "Note", text: "").shown)
        struct Rows: Decodable { struct Row: Decodable { let input: String; let text: String }; let answer: [Row] }
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("contracts/door-case-reason.json")
        for row in try JSONDecoder().decode(Rows.self, from: Data(contentsOf: url)).answer {
            XCTAssertFalse(row.text.contains("\n"), row.text)
            XCTAssertTrue(Reason(by: "taf", label: "Note", text: row.text).shown, row.text)
        }
    }
}
