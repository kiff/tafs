import XCTest
@testable import Tafs

/// Decline on a change's card (`POST /v1/tafs/{id}/versions/{n}/decline`): tafs cloud's real answers, as its tests write them in
/// contracts/, read by this app. A version its person said no to says so in tafs cloud's word, and offers no yes.
@MainActor
final class DeclineTests: XCTestCase {
    private func answer(_ name: String) throws -> Data {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("contracts/\(name).json")
        let root = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any]
        return try JSONSerialization.data(withJSONObject: try XCTUnwrap(root?["answer"]))
    }

    private func stubbedSession() -> URLSession {
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        return URLSession(configuration: config)
    }

    override func tearDown() {
        Keychain.delete(AppModel.tokenAccount)
        super.tearDown()
    }

    /// The versions as tafs cloud lists them with one declined: that one says so, in its word; the live one doesn't.
    func testAVersionItsPersonDeclinedSaysSo() throws {
        let state = try KIFFClient.decoder.decode(TafsCloud.VersionState.self, from: answer("taf-versions-declined"))
        let two = try XCTUnwrap(state.versions.first { $0.n == 2 })
        XCTAssertEqual(two.declined, true)
        XCTAssertEqual(two.declinedWords, "Declined")
        XCTAssertNil(try XCTUnwrap(state.versions.first { $0.n == 1 }).declined)
        let said = try KIFFClient.decoder.decode(TafsCloud.VersionDeclined.self, from: answer("version-declined"))
        XCTAssertEqual(said, TafsCloud.VersionDeclined(declined: [2], words: "Declined"))
    }

    /// A version's note on a computer's request is drawn whole and as every served word is (`KIFFMapping.visibleLines`): its line
    /// breaks kept, a direction mark or a control character never standing in what the person reads before Face ID.
    func testARequestsNoteIsDrawnAsServedWordsAre() throws {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/Views/ComputerAskCard.swift")
        let card = try String(contentsOf: url, encoding: .utf8)
        XCTAssertFalse(card.contains("Text(note)"), "no note drawn raw")
        XCTAssertEqual(card.components(separatedBy: "Text(KIFFMapping.visibleLines(note))").count - 1, 4, "each frame's note")
        XCTAssertEqual(KIFFMapping.visibleLines("Refunds up to 30\nIts hours stay"), "Refunds up to 30\nIts hours stay", "a line break kept")
        XCTAssertFalse(KIFFMapping.visibleLines("Refunds \u{202E}03 ot pu").unicodeScalars.contains { $0.value == 0x202E }, "a direction mark gone")
    }

    /// Decline posts the no, then reads the versions again, so the card says it was declined; a refusal says tafs cloud's words.
    func testDeclineEndsTheVersionAndTheCardSaysSo() async throws {
        let session = stubbedSession()
        let model = AppModel(signer: StubSigner(),
                             kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
                             cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session))
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([HomeJSON.rae]))
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[{"id":"depl_1","name":"Rae","job":"refunds","kiff_agent":"rae-k3f9","status":"active"}]}"#)
        StubProtocol.responses["GET /v1/me/access"] = (200, #"{"agents":{"rae-k3f9":{"use":true,"oversee":true,"manage":true,"groups":[]}}}"#)
        await model.useSession("kiff_dev_x")
        XCTAssertTrue(model.manages(try XCTUnwrap(model.tafs.first { $0.name == "Rae" }?.id)), "its manager says no")
        let tafID = try XCTUnwrap(model.tafs.first { $0.name == "Rae" }?.id)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/decline"] = (200, String(decoding: try answer("version-declined"), as: UTF8.self))
        // The versions as they stood, then a read after the no that fails: tafs cloud's answer alone says it was declined.
        var plain = try XCTUnwrap(JSONSerialization.jsonObject(with: try answer("taf-versions-declined")) as? [String: Any])
        plain["versions"] = (plain["versions"] as? [[String: Any]])?.map { v in
            v.filter { $0.key != "declined" && $0.key != "declined_words" }
        }
        let before = String(decoding: try JSONSerialization.data(withJSONObject: plain), as: UTF8.self)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, before)
        await model.loadVersions(tafID)
        XCTAssertNil(model.declinedWords(2, of: tafID), "waiting before the no")
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (500, #"{"error":"down"}"#)
        let said = await model.declineVersion(2, of: tafID)
        XCTAssertTrue(said)
        XCTAssertEqual(model.declinedWords(2, of: tafID), "Declined", "said from tafs cloud's answer, though the read after it failed")
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, String(decoding: try answer("taf-versions-declined"), as: UTF8.self))
        StubProtocol.sent = []
        let done = await model.declineVersion(2, of: tafID)
        XCTAssertTrue(done, model.lastError ?? "")
        let posted = try XCTUnwrap(StubProtocol.sent.first { $0.url?.path == "/v1/tafs/depl_1/versions/2/decline" })
        XCTAssertEqual(posted.httpMethod, "POST")
        XCTAssertNil(posted.value(forHTTPHeaderField: "KIFF-Device-Signature"), "a no signs nothing")
        XCTAssertEqual(model.declinedWords(2, of: tafID), "Declined", "the card says it, in tafs cloud's word")
        XCTAssertNil(model.declinedWords(1, of: tafID))
        // A version in use can't be declined: tafs cloud's words, and nothing more.
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/decline"] = (409, #"{"error":"version 2 is live","code":"version_in_use","words":"Pause the taf first."}"#)
        let refused = await model.declineVersion(2, of: tafID)
        XCTAssertFalse(refused)
        XCTAssertEqual(model.lastError, "Pause the taf first.")
    }
}
