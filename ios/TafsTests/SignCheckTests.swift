import XCTest
@testable import Tafs

/// Shown = signed, one check for a draft KIFF takes as it is sent (`POST /v1/me/agent-drafts`), case for case with Android's
/// `SignCheckTest`: signed only when every Card in its exact bytes is the step's agent's and came back worded by this phone's
/// own KIFF preview, and its digests are the preview's. No Card's figures are held here.
final class SignCheckTests: XCTestCase {
    private let agent = "agent-support"
    private var draft: String {
        #"{"agent_id":"\#(agent)","label":"Support","cards":[{"id":"c1","subject":"\#(agent)","domain":"gateway","grants":[{"action":"phone_number_claim"}]}],"openings_digest":"op1","contract_digest":"ct1"}"#
    }
    private func jcs(_ s: String) -> Data { try! JCS.canonical(Data(s.utf8)) }
    /// KIFF's answer to the phone's own preview of the bytes: each Card worded, with KIFF's digests.
    private func preview(cards: String = #"[{"id":"c1","lines":["Claim: this one number"]}]"#, op: String = "op1", ct: String = "ct1") -> Data {
        Data(#"{"agent_id":"\#(agent)","cards":\#(cards),"openings_digest":"\#(op)","contract_digest":"\#(ct)"}"#.utf8)
    }
    private var expect: SignCheck.Expected { .init(agent: agent) }
    private func draftCheck(_ d: String? = nil, preview p: Data?? = .none) -> SignCheck.Out {
        SignCheck.draft(jcs(d ?? draft), preview: p ?? preview(), expected: expect)
    }
    private func refused(_ out: SignCheck.Out, _ why: String, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertEqual(out, .refuse(why: why), file: file, line: line)
    }

    func testTheDraftKIFFWordedSignsAndDrawsKIFFsLines() {
        XCTAssertEqual(draftCheck(), .sign(lines: [["Claim: this one number"]]))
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
        // Lines that draw nothing are none: a zero-width space alone, or only hidden characters, spaces and a direction mark.
        refused(draftCheck(preview: preview(cards: #"[{"id":"c1","lines":["\u200b"]}]"#)), "unworded")
        refused(draftCheck(preview: preview(cards: #"[{"id":"c1","lines":["\u2060\ufeff"," \u00ad\u200e"]}]"#)), "unworded")
        // One inside a line keeps the line, as sent; a line beside it that draws nothing goes.
        XCTAssertEqual(draftCheck(preview: preview(cards: #"[{"id":"c1","lines":["Claim: this one\u200b number","\u200b"]}]"#)),
                       .sign(lines: [["Claim: this one\u{200B} number"]]))
    }

    /// Condition 2: a key a draft doesn't hold refuses.
    func testAKeyTheCheckDoesntKnowSignsNothing() {
        refused(draftCheck(draft.replacingOccurrences(of: #""label":"Support","#, with: #""label":"Support","widen":true,"#)), "keys")
    }

    /// Condition 3: the draft is for the step's own agent, at the top and on each Card.
    func testADraftForAnotherAgentSignsNothing() {
        refused(draftCheck(draft.replacingOccurrences(of: #""agent_id":"\#(agent)""#, with: #""agent_id":"agent-other""#)), "agent")
        refused(draftCheck(draft.replacingOccurrences(of: #""subject":"\#(agent)""#, with: #""subject":"agent-other""#)), "agent")
        refused(draftCheck(draft.replacingOccurrences(of: #""subject":"\#(agent)","#, with: "")), "agent")  // a Card with no subject
        // A blank agent never signs, even with every name blank alike.
        let blank = draft.replacingOccurrences(of: agent, with: "")
        refused(SignCheck.draft(jcs(blank), preview: preview(), expected: .init(agent: "")), "agent")
    }

    /// Condition 5: fail closed.
    func testNoPreviewOrBytesThatArentTheirOwnJCSSignNothing() {
        refused(draftCheck(preview: .some(nil)), "preview")
        let spaced = Data(String(decoding: jcs(draft), as: UTF8.self).replacingOccurrences(of: ",", with: ", ").utf8)
        refused(SignCheck.draft(spaced, preview: preview(), expected: expect), "canonical")
        refused(SignCheck.draft(Data("not json".utf8), preview: preview(), expected: expect), "canonical")
    }
}
