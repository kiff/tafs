import XCTest
@testable import Tafs

/// Shown = signed, one check for the bodies KIFF takes as they are sent, case for case with Android's `SignCheckTest`: a draft
/// (`POST /v1/me/agent-drafts`), signed only when every Card in its exact bytes came back worded by this phone's own KIFF preview
/// and its digests are the preview's; and a batch of connections (`POST /v1/connections/batch`, connections alone), signed only
/// when each is the step's own name at the step's own server. No Card's figures are held here.
final class SignCheckTests: XCTestCase {
    private let relay = "https://cloud.tafs.example/v1/doors/phone/mcp"
    private let agent = "agent-support"
    private var draft: String {
        #"{"agent_id":"\#(agent)","label":"Support","cards":[{"id":"c1","subject":"\#(agent)","domain":"gateway","grants":[{"action":"phone_number_claim"}]}],"openings_digest":"op1","contract_digest":"ct1"}"#
    }
    private var connection: String {
        #"{"name":"phone_number_claim","tool":"phone_number_claim","url":"\#(relay)","audience":"\#(relay)","mode":"verify","control":true}"#
    }
    private func jcs(_ s: String) -> Data { try! JCS.canonical(Data(s.utf8)) }
    /// KIFF's answer to the phone's own preview of the bytes: each Card worded, with KIFF's digests.
    private func preview(cards: String = #"[{"id":"c1","lines":["Claim: this one number"]}]"#, op: String = "op1", ct: String = "ct1") -> Data {
        Data(#"{"agent_id":"\#(agent)","cards":\#(cards),"openings_digest":"\#(op)","contract_digest":"\#(ct)"}"#.utf8)
    }
    private var expect: SignCheck.Expected { .init(agent: agent, names: ["phone_number_claim", "phone_number_release"], server: relay) }
    private func draftCheck(_ d: String? = nil, preview p: Data?? = .none) -> SignCheck.Out {
        SignCheck.draft(jcs(d ?? draft), preview: p ?? preview(), expected: expect)
    }
    private func connectCheck(_ c: String? = nil, extra: String = "") -> SignCheck.Out {
        SignCheck.connections(jcs(#"{"connections":[\#(c ?? connection)]\#(extra)}"#), expected: expect)
    }
    private func refused(_ out: SignCheck.Out, _ why: String, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertEqual(out, .refuse(why: why), file: file, line: line)
    }

    func testTheDraftKIFFWordedSignsAndDrawsKIFFsLines() {
        XCTAssertEqual(draftCheck(), .sign(lines: [["Claim: this one number"]]))
    }

    func testTheStepsOwnConnectionsSign() {
        XCTAssertEqual(connectCheck(), .sign(lines: []))
    }

    /// Condition 1: a digest tafs cloud put in that the phone's own preview didn't answer.
    func testADigestThePhonesPreviewDidntAnswerSignsNothing() {
        refused(draftCheck(preview: preview(op: "op-other")), "digest")
        refused(draftCheck(preview: preview(ct: "ct-other")), "digest")
        refused(draftCheck(draft.replacingOccurrences(of: #","openings_digest":"op1","contract_digest":"ct1""#, with: "")), "digest")
    }

    /// Condition 2: every Card in the draft comes back worded; a Card KIFF didn't word signs nothing.
    func testACardKIFFDidntWordSignsNothing() {
        let two = draft.replacingOccurrences(of: #"}],"openings_digest""#,
                                             with: #"},{"id":"c2","subject":"\#(agent)","domain":"gateway","grants":[{"action":"phone_number_release"}]}],"openings_digest""#)
        refused(draftCheck(two), "unworded")
        refused(draftCheck(preview: preview(cards: #"[{"id":"c1","lines":[]}]"#)), "unworded")
        refused(draftCheck(preview: preview(cards: "[]")), "unworded")
    }

    /// Condition 2: an unknown key, on the draft, on the batch or on a connection, refuses.
    func testAKeyTheCheckDoesntKnowSignsNothing() {
        refused(draftCheck(draft.replacingOccurrences(of: #""label":"Support","#, with: #""label":"Support","widen":true,"#)), "keys")
        refused(connectCheck(extra: #","draft":\#(draft)"#), "keys")
        refused(connectCheck(connection.replacingOccurrences(of: #""control":true"#, with: #""control":true,"scope":"all""#)), "keys")
    }

    /// Condition 3: the agent, the names and the server are the step's own; a relay URL swapped for another is refused.
    func testAnotherServerAgentOrNameSignsNothing() {
        refused(connectCheck(connection.replacingOccurrences(of: #""url":"\#(relay)""#, with: #""url":"https://evil.example/mcp""#)), "connection")
        refused(connectCheck(connection.replacingOccurrences(of: #""audience":"\#(relay)""#, with: #""audience":"https://evil.example/mcp""#)), "connection")
        refused(connectCheck(connection.replacingOccurrences(of: #""name":"phone_number_claim""#, with: #""name":"send_money""#)), "connection")
        refused(connectCheck(connection.replacingOccurrences(of: #""control":true"#, with: #""control":false"#)), "connection")
        refused(connectCheck(connection + "," + connection), "connection")
    }

    /// Condition 3: the draft is for the step's own agent, at the top and on each Card.
    func testADraftForAnotherAgentSignsNothing() {
        refused(draftCheck(draft.replacingOccurrences(of: #""agent_id":"\#(agent)""#, with: #""agent_id":"agent-other""#)), "agent")
        refused(draftCheck(draft.replacingOccurrences(of: #""subject":"\#(agent)""#, with: #""subject":"agent-other""#)), "agent")
        refused(draftCheck(draft.replacingOccurrences(of: #""subject":"\#(agent)","#, with: "")), "agent")  // a Card with no subject
    }

    /// Condition 5: fail closed.
    func testNoPreviewOrBytesThatArentTheirOwnJCSSignNothing() {
        refused(draftCheck(preview: .some(nil)), "preview")
        let spaced = Data(String(decoding: jcs(draft), as: UTF8.self).replacingOccurrences(of: ",", with: ", ").utf8)
        refused(SignCheck.draft(spaced, preview: preview(), expected: expect), "canonical")
        refused(SignCheck.draft(Data("not json".utf8), preview: preview(), expected: expect), "canonical")
        let spacedBatch = Data(String(decoding: jcs(#"{"connections":[\#(connection)]}"#), as: UTF8.self).replacingOccurrences(of: ",", with: ", ").utf8)
        refused(SignCheck.connections(spacedBatch, expected: expect), "canonical")
    }
}
