import XCTest
@testable import Tafs

/// Export my chats (kiff/tafs#424): the person's own export from tafs cloud, as two files.
@MainActor
final class ExportChatsTests: XCTestCase {
    override func tearDown() {
        Keychain.delete(AppModel.tokenAccount)
        super.tearDown()
    }

    private let body = #"{"exported_at":"2026-11-01T18:00:00Z","account":"acme","person":"u_ana","tafs":[{"id":"depl_1","name":"Rae","chats":[{"session":"sesn_9","kind":"chat","messages":[{"from":"taf","text":"Refunded."}]}],"notes":[]}],"readable":"Your chats in tafs\n\nRae\n- Refunded."}"#

    /// tafs.json is the answer without readable; tafs.txt is readable.
    /// A refused export says why by what came back, as Android's: tafs cloud's own line, else what its status means, and
    /// "check your connection" only when no answer came.
    func testARefusedExportSaysWhyByWhatCameBack() {
        func refused(_ status: Int, line: String? = nil, words: String? = nil) -> String {
            var error = TafsCloud.CloudError(status: status, message: "raw")
            error.line = line
            error.words = words
            return AppModel.exportWhy(error)
        }
        XCTAssertEqual(refused(503), Words.Export.notExported(why: Words.Error.down), "a 503 is ours, never the connection")
        // tafs cloud's cap, as it sends it (`words`, never `line`): its own line, as it comes.
        let cap = "You have too many chats with one taf to export them all at once, so nothing was exported. Contact support."
        XCTAssertEqual(refused(503, words: cap), cap, "tafs cloud's words for the cap, as they come")
        XCTAssertEqual(refused(503, line: "A line of its own."), "A line of its own.")
        XCTAssertEqual(refused(500, words: "  "), Words.Export.notExported(why: Words.Error.down), "blank words aren't a line")
        XCTAssertEqual(refused(401), Words.Export.notExported(why: Words.Error.youreSignedOut))
        XCTAssertEqual(refused(0), Words.Export.notExported(why: Words.Error.ours), "an answer that isn't an export")
        XCTAssertEqual(AppModel.exportWhy(URLError(.notConnectedToInternet)), Words.Connect.chatsWereNotExportedCheck, "no answer came")
        XCTAssertNotEqual(refused(503), Words.Connect.chatsWereNotExportedCheck)
    }

    func testTheExportSplitsIntoItsTwoFiles() throws {
        let (json, text) = try TafsCloud.splitExport(Data(body.utf8))
        XCTAssertEqual(text, "Your chats in tafs\n\nRae\n- Refunded.")
        let kept = try XCTUnwrap(JSONSerialization.jsonObject(with: json) as? [String: Any])
        XCTAssertNil(kept["readable"], "the text isn't in the JSON")
        XCTAssertEqual(kept["person"] as? String, "u_ana")
        XCTAssertEqual((kept["tafs"] as? [[String: Any]])?.first?["name"] as? String, "Rae")
    }

    func testSignedInItAsksTafsCloudAndSavesBothFiles() async throws {
        StubProtocol.responses = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let model = AppModel(signer: StubSigner(), kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
                             cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session))
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([HomeJSON.rae]))
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[{"id":"depl_1","name":"Rae","job":"refunds","kiff_agent":"rae-k3f9","status":"active"}]}"#)
        await model.useSession("kiff_dev_x")
        XCTAssertEqual(model.mode, .kiff)

        StubProtocol.responses["GET /v1/me/chats/export"] = (200, body)
        let result = await model.exportChats()
        let files = try XCTUnwrap(result.files, result.why ?? "")
        XCTAssertEqual(files.map(\.lastPathComponent), ["tafs-chats.json", "tafs-chats.txt"])
        XCTAssertEqual(try String(contentsOf: files[1], encoding: .utf8), "Your chats in tafs\n\nRae\n- Refunded.")
        let get = try XCTUnwrap(StubProtocol.sent.first { $0.url?.path == "/v1/me/chats/export" })
        XCTAssertEqual(get.value(forHTTPHeaderField: "Authorization"), "Bearer kiff_dev_x")

        StubProtocol.responses["GET /v1/me/chats/export"] = (502, #"{"error":"agents down"}"#)
        let failed = await model.exportChats()
        XCTAssertNil(failed.files)
        // A 502 came back: it's ours, never "check your connection" (an answer came).
        XCTAssertEqual(failed.why, Words.Export.notExported(why: Words.Error.down))

        // Signing out takes the last export's files with it: nothing of the chats stays on the phone.
        StubProtocol.responses["POST /v1/auth/device/logout"] = (200, "{}")
        XCTAssertTrue(FileManager.default.fileExists(atPath: files[0].path))
        let signedOut = await model.signOut()
        XCTAssertTrue(signedOut)
        XCTAssertFalse(FileManager.default.fileExists(atPath: files[0].path))
        XCTAssertFalse(FileManager.default.fileExists(atPath: AppModel.exportedFiles.path))
    }
}
