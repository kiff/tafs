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

    /// tafs cloud's own lines, drawn as served (the Mac's way; a phone takes the short form): the case's "Since", the reason's
    /// and the draft's short headings, and whose a sent reply was.
    func testTheServedLinesAreReadAsTafsCloudWritesThem() throws {
        let c = try contract().answer.case
        XCTAssertEqual(c.sinceLine, "Since 24 Oct")
        XCTAssertEqual(c.proposal?.reason?.heading, "Note from Refunds · not sent")
        XCTAssertEqual(c.proposal?.draft?.heading, "Not sent yet")
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let sent = try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent("contracts/door-case-sent.json"))) as? [String: Any]
        let sentCase = try KIFFClient.decoder.decode(TafsCloud.DoorCase.self, from: JSONSerialization.data(withJSONObject: try XCTUnwrap(sent?["answer"])))
        XCTAssertEqual(sentCase.messages.last?.byLine, "Sent by Refunds")
        let list = try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent("contracts/door-cases.json"))) as? [String: Any]
        let listed = try KIFFClient.decoder.decode(TafsCloud.DoorCases.self,
                                                   from: JSONSerialization.data(withJSONObject: try XCTUnwrap((list?["answer"] as? [String: Any])?["list"])))
        XCTAssertEqual(listed.cases.first?.sinceLine, "Since 24 Oct")
        // A served line with nothing drawable is none; marks and controls never reach the screen.
        XCTAssertNil(TafsCloud.DoorCase.served(" \u{200F} "))
        XCTAssertEqual(TafsCloud.DoorCase.served("Since\u{7}24\u{202E} Oct"), "Since 24 Oct")
        // With no short form, the line; with neither, the label (the reason) or nothing (the draft).
        let bare = TafsCloud.DoorCase.Reason(by: "taf", label: "Note from Refunds", text: "x")
        XCTAssertEqual(bare.heading, "Note from Refunds")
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
        XCTAssertThrowsError(try KIFFClient.decoder.decode(TafsCloud.DoorCases.self, from: Data(#"{"cases":[{"id":"c1","door":"email","from":"a@b.example","status":"handled","at":"2026-10-24T09:00:00.000Z","messages":2,"actions":[]},{"id":"bad"}]}"#.utf8)))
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

    /// The list's rows and a case as tafs cloud's cases.ts serves them: the row's proposal a kind and its messages a count,
    /// closed a record, a reply sent with no id, and lists left out read as empty.
    func testRowsAndACaseReadAsServed() throws {
        let list = #"{"cases":[{"id":"c1","door":"email","app":"gmail","label":"Gmail","from":"ben@example.com","name":"Ben","status":"waiting_on_you","proposal":"draft","at":"2026-12-06T01:00:00.000Z","messages":3,"actions":[{"id":"send","label":"Send","signed":true,"prompt":"Send to Ben?"},{"id":"close","label":"Close"}]},{"id":"c2","door":"email","app":"gmail","label":"Gmail","from":"ann@example.com","status":"closed","closed":{"at":"2026-12-05T10:00:00.000Z","how":"archive","undo_until":"2027-01-04T10:00:00.000Z"},"at":"2026-12-05T09:00:00.000Z","messages":1,"actions":[{"id":"undo","label":"Undo"}]}]}"#
        let rows = try KIFFClient.decoder.decode(TafsCloud.DoorCases.self, from: Data(list.utf8)).cases
        XCTAssertEqual(rows.map(\.id), ["c1", "c2"])
        XCTAssertEqual(rows[0].proposal, "draft")
        XCTAssertEqual(rows[0].messages, 3)
        XCTAssertEqual(rows[0].who, "Ben")
        XCTAssertEqual(rows[1].closed, TafsCloud.DoorCase.Closed(at: "2026-12-05T10:00:00.000Z", how: "archive", undoUntil: "2027-01-04T10:00:00.000Z"))
        let one = #"{"id":"c3","door":"email","app":"gmail","from":"cy@example.com","status":"waiting_on_you","proposal":{"kind":"needs_you","cant_do":"no_app","needs":["calendar"]},"closed":{"at":"2026-12-05T10:00:00.000Z","how":"close"},"at":"2026-12-06T01:00:00.000Z","messages":[{"id":"m1","dir":"in","from":"cy@example.com","to":"desk@example.com","attachments":0,"proof":"pass","at":"2026-12-06T00:00:00.000Z"},{"dir":"out","from":"desk@example.com","to":"cy@example.com","text":"On it.","attachments":0,"by":"owner","at":"2026-12-06T00:30:00.000Z"}],"actions":[{"id":"connect_app","label":"Connect"}]}"#
        let c = try KIFFClient.decoder.decode(TafsCloud.DoorCase.self, from: Data(one.utf8))
        XCTAssertEqual(c.messages.map(\.id), ["m1", nil])
        XCTAssertEqual(c.messages.last?.by, "owner")
        XCTAssertEqual(c.proposal?.cantDo, "no_app")
        XCTAssertEqual(c.proposal?.needs, ["calendar"])
        XCTAssertEqual(c.closed?.how, "close")
        let lean = try KIFFClient.decoder.decode(TafsCloud.DoorCase.self, from: Data(#"{"id":"c4","door":"email","from":"a@b.example","status":"working","at":"2026-12-06T01:00:00.000Z"}"#.utf8))
        XCTAssertEqual(lean.messages, [])
        XCTAssertEqual(lean.actions, [])
        XCTAssertEqual(try KIFFClient.decoder.decode(TafsCloud.DoorCases.self, from: Data("{}".utf8)).cases, [])
    }

    /// The buttons a case draws: tafs cloud's, in its order, only ones this build takes, each with a label; a signed one only
    /// with tafs cloud's prompt; Edit only beside Send (as Android's `DoorCases.drawn`).
    func testOnlyTheOfferedButtonsThisBuildTakesAreDrawn() throws {
        typealias A = TafsCloud.DoorCase.Action
        var c = TafsCloud.DoorCase(id: "c1", door: "email", from: "a@b.example", status: "waiting_on_you", at: "2026-12-06T01:00:00.000Z")
        c.actions = [A(id: "send", label: "Send", signed: true, prompt: "Send to A?"), A(id: "edit", label: "Edit"),
                     A(id: "reply_myself", label: "Reply myself", signed: true), A(id: "later", label: "Later"),
                     A(id: "close", label: " "), A(id: "archive", label: "Archive")]
        XCTAssertEqual(c.drawnActions.map(\.id), ["send", "edit", "archive"], "no prompt, unknown, or blank label: not drawn")
        c.actions = [A(id: "edit", label: "Edit"), A(id: "close", label: "Close")]
        XCTAssertEqual(c.drawnActions.map(\.id), ["close"], "Edit only beside Send")
        // A prompt or a label that draws nothing is blank: nothing is signed under it, and it isn't drawn.
        c.actions = [A(id: "send", label: "Send", signed: true, prompt: "\u{200B}"), A(id: "archive", label: "\u{2060}\u{FEFF}"), A(id: "close", label: "Close")]
        XCTAssertEqual(c.drawnActions.map(\.id), ["close"], "a prompt or a label that draws nothing: not drawn, never signed")
    }

    /// Send of the draft as drawn names only its hash, and only when this device's hash is tafs cloud's; an edit sends the
    /// edited text with its own hash.
    func testSendIsTheDraftAsDrawnOrTheOwnersEdit() throws {
        let text = "Hi Cara, we'll come back to you."
        let draft = TafsCloud.DoorCase.Draft(to: "cara@shop.example", subject: "Re: Order 88", text: text, textSHA256: TafsCloud.textSHA256(text))
        XCTAssertEqual(TafsCloud.sendBody(draft, edited: nil), TafsCloud.caseActionBody(action: "send", textSHA256: draft.textSHA256))
        XCTAssertEqual(TafsCloud.sendBody(draft, edited: text), TafsCloud.caseActionBody(action: "send", textSHA256: draft.textSHA256))
        let edit = text + " Thanks."
        XCTAssertEqual(TafsCloud.sendBody(draft, edited: edit), TafsCloud.caseActionBody(action: "send", text: edit, textSHA256: TafsCloud.textSHA256(edit)))
        let stale = TafsCloud.DoorCase.Draft(to: draft.to, subject: draft.subject, text: text, textSHA256: String(repeating: "0", count: 64))
        XCTAssertNil(TafsCloud.sendBody(stale, edited: nil), "not drawn as served: nothing is signed")
    }

    /// A message's attachments read by name, and a list left out is none (only the count is drawn).
    func testAttachmentNamesRead() throws {
        let m = try KIFFClient.decoder.decode(TafsCloud.DoorCase.Message.self, from: Data(#"{"dir":"in","from":"a@b.example","attachments":2,"attachment_names":["invoice.pdf","photo.jpg"],"at":"2026-12-06T00:00:00.000Z"}"#.utf8))
        XCTAssertEqual(m.attachmentNames, ["invoice.pdf", "photo.jpg"])
        let bare = try KIFFClient.decoder.decode(TafsCloud.DoorCase.Message.self, from: Data(#"{"dir":"in","from":"a@b.example","attachments":1,"at":"2026-12-06T00:00:00.000Z"}"#.utf8))
        XCTAssertNil(bare.attachmentNames)
        XCTAssertEqual(bare.attachments, 1)
    }

    /// tafs cloud's list contract (`contracts/door-cases.json`, written by its own tests): the rows, and each case whole.
    func testTheListContractReads() throws {
        struct Cases: Decodable { struct Answer: Decodable { let list: TafsCloud.DoorCases; let cases: [TafsCloud.DoorCase] }; let answer: Answer }
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("contracts/door-cases.json")
        let c = try KIFFClient.decoder.decode(Cases.self, from: Data(contentsOf: url)).answer
        XCTAssertEqual(c.list.cases.count, 2)
        let open = try XCTUnwrap(c.list.cases.first { $0.status == "waiting_on_you" })
        XCTAssertEqual(open.proposal, "draft")
        XCTAssertGreaterThan(open.messages, 0)
        let archived = try XCTUnwrap(c.list.cases.first { $0.status == "closed" })
        XCTAssertEqual(archived.closed?.how, "archive")
        XCTAssertNotNil(archived.closed?.undoUntil)
        XCTAssertTrue(c.cases.contains { $0.messages.contains { $0.dir == "out" && $0.id == nil } }, "a reply sent has no id")
        let noApp = try XCTUnwrap(c.cases.first { $0.proposal?.cantDo == "no_app" })
        XCTAssertNotNil(noApp.proposal?.draft)
        XCTAssertEqual(noApp.drawnActions.map(\.id), noApp.actions.map(\.id), "every offered button is one this build draws")
        XCTAssertEqual(noApp.actions.filter(\.isSigned).map(\.id), ["send", "reply_myself"])
    }

    /// A held draft's reasons (`proposal.concerns`, contracts/door-case-concerns.json's shape) are read as a held reply's: each
    /// line drawn above Send; a list that doesn't read, or a blank entry, is drawn as the unread line, with Send kept below it.
    func testAHeldDraftsReasonsComeBeforeSendAndUnreadOnesAreSaidSo() throws {
        func view(_ concerns: String) throws -> TafsCloud.DoorCase {
            let json = #"{"id":"c1","door":"email","from":"ben@partner.example","status":"waiting_on_you","at":"2026-12-06T10:00:00.000Z","proposal":{"kind":"draft","draft":{"to":"ben@partner.example","subject":"Re: Order 4471","text":"Hi","text_sha256":"h"}"# + concerns + #"},"actions":[{"id":"send","label":"Send","signed":true,"prompt":"Send to Ben?"},{"id":"edit","label":"Edit"},{"id":"close","label":"Close"}]}"#
            return try KIFFClient.decoder.decode(TafsCloud.DoorCase.self, from: Data(json.utf8))
        }
        let read = try view(#","concerns":["It links a site this door doesn't allow (kiff-login.example)."]"#)
        XCTAssertEqual(read.proposal?.concerns, ["It links a site this door doesn't allow (kiff-login.example)."])
        XCTAssertFalse(read.proposal?.concernsUnread ?? true)
        XCTAssertEqual(read.drawnActions.map(\.id), ["send", "edit", "close"], "Send is drawn with its reasons, Edit beside it")
        for bad in [#","concerns":"a link""#, #","concerns":["ok"," "]"#, #","concerns":[7]"#] {
            let held = try view(bad)
            XCTAssertTrue(held.proposal?.concernsUnread ?? false, bad)
            XCTAssertEqual(held.drawnActions.map(\.id), ["send", "edit", "close"], "Send stays, under the unread line: \(bad)")
        }
        XCTAssertEqual(try view("").drawnActions.map(\.id), ["send", "edit", "close"], "no reasons, nothing held back")
    }

    /// tafs cloud's held draft with its reasons (contracts/door-case-concerns.json), in French and English: each reason read
    /// exactly as worded, and Send drawn with them.
    func testTheContractsHeldDraftReadsItsReasonsInEachLanguage() throws {
        let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let file = try Data(contentsOf: repo.appendingPathComponent("contracts/door-case-concerns.json"))
        let answer = try XCTUnwrap((JSONSerialization.jsonObject(with: file) as? [String: Any])?["answer"] as? [String: Any])
        XCTAssertEqual(Set(answer.keys), ["fr", "en"])
        for (lang, value) in answer {
            var body = try XCTUnwrap(value as? [String: Any], lang)
            // The contract keeps the proposal and actions; a case's own fields are filled in to read it as one.
            body.merge(["id": "c1", "door": "email", "from": "ben@partner.example", "status": "waiting_on_you", "at": "2026-12-06T10:00:00.000Z"]) { kept, _ in kept }
            let read = try KIFFClient.decoder.decode(TafsCloud.DoorCase.self, from: JSONSerialization.data(withJSONObject: body))
            let concerns = try XCTUnwrap((body["proposal"] as? [String: Any])?["concerns"] as? [String], lang)
            XCTAssertFalse(concerns.isEmpty, lang)
            XCTAssertEqual(read.proposal?.concerns, concerns, lang)
            XCTAssertFalse(read.proposal?.concernsUnread ?? true, lang)
            XCTAssertTrue(read.drawnActions.contains { $0.id == "send" }, "with its reasons read, Send is drawn: \(lang)")
        }
    }
}
