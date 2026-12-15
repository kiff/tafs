import CryptoKit
import XCTest
@testable import Tafs

/// Download my data (design/download-my-data-mockup): the state as tafs cloud answers it, the tap with this phone's
/// proofs for planque's part, and Settings' row taking Export my chats' place only where tafs cloud offers it.
@MainActor
final class DownloadMyDataTests: XCTestCase {
    private static let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        .deletingLastPathComponent()

    private func stubbedCloud() -> TafsCloud {
        StubProtocol.responses = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        return TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: URLSession(configuration: config))
    }

    private func read(_ json: String) -> TafsCloud.DataExport { .read(Data(json.utf8)) }

    /// Each state as the route answers it (runtime/src/cloud/data-export-job.ts, `dataExportStatus`).
    func testEachStateReadsAsTafsCloudSendsIt() {
        XCTAssertEqual(read(#"{"status":"none"}"#).status, .none)
        XCTAssertEqual(read(#"{"status":"preparing","at":"2026-12-08T17:00:00Z"}"#), .init(status: .preparing, at: "2026-12-08T17:00:00Z"))
        XCTAssertEqual(read(#"{"status":"failed","at":"2026-12-08T17:00:00Z"}"#).status, .failed)
        let ready = read(#"{"status":"ready","at":"2026-12-08T17:00:00Z","size":12400000,"url":"https://exports.test/z?sig=1","expires":"2026-12-08T17:01:00Z"}"#)
        XCTAssertEqual(ready.status, .ready)
        XCTAssertEqual(ready.size, 12_400_000)
        XCTAssertEqual(ready.url?.absoluteString, "https://exports.test/z?sig=1")
    }

    /// Read leniently, never into a wait that won't end: an unknown status is none, and ready counts only with an https
    /// link (an http one, none at all, or a size that's a boolean, isn't taken).
    func testAnUnknownStatusIsNoneAndReadyNeedsAnHttpsLink() {
        XCTAssertEqual(read(#"{"status":"archived"}"#).status, .none)
        XCTAssertEqual(read("not json").status, .none)
        XCTAssertEqual(read(#"{"status":"ready","url":"http://exports.test/z"}"#).status, .failed)
        // A user or a password in the link reads failed too, as tafs cloud, Linux and Windows refuse it.
        XCTAssertEqual(read(#"{"status":"ready","url":"https://u@exports.test/z"}"#).status, .failed)
        XCTAssertEqual(read(#"{"status":"ready","url":"https://u:p@exports.test/z"}"#).status, .failed)
        XCTAssertEqual(read(#"{"status":"ready","url":"https://:p@exports.test/z"}"#).status, .failed)
        // An empty user (`@` alone) is refused too, whichever way this iOS's URL parser reads it.
        XCTAssertEqual(read(#"{"status":"ready","url":"https://@exports.test/z"}"#).status, .failed)
        XCTAssertEqual(read(#"{"status":"ready"}"#).status, .failed)
        XCTAssertNil(read(#"{"status":"ready","size":true,"url":"https://exports.test/z"}"#).size)
        // A size below zero is left out too, and the answer still reads ready; zero is a size.
        XCTAssertNil(read(#"{"status":"ready","size":-1,"url":"https://exports.test/z"}"#).size)
        XCTAssertEqual(read(#"{"status":"ready","size":-1,"url":"https://exports.test/z"}"#).status, .ready)
        XCTAssertEqual(read(#"{"status":"ready","size":0,"url":"https://exports.test/z"}"#).size, 0)
    }

    /// Off (404, `data_export_off`) reads as nil, so Settings keeps Export my chats; on, the state.
    func testOffIsNilAndOnIsTheState() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["GET /v1/me/data-export"] = (404, #"{"error":"data_export_off"}"#)
        let off = try await cloud.dataExport()
        XCTAssertNil(off)
        StubProtocol.responses["GET /v1/me/data-export"] = (200, #"{"status":"none"}"#)
        let on = try await cloud.dataExport()
        XCTAssertEqual(on?.status, TafsCloud.DataExport.Status.none)
    }

    /// The tap sends planque's proofs as `planque_signatures`, `account` only when there is one, and none at all when
    /// planque couldn't be signed for (the zip's README then says its part is missing).
    func testTheTapSendsPlanquesProofs() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["POST /v1/me/data-export"] = (200, #"{"status":"preparing","at":"2026-12-08T17:00:00Z"}"#)
        let started = try await cloud.startDataExport(mine: "t=1,v1=m,d=dev", account: nil)
        XCTAssertEqual(started?.status, .preparing)
        let sent = try XCTUnwrap(StubProtocol.sent.last { $0.httpMethod == "POST" && $0.url?.path == "/v1/me/data-export" })
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: try XCTUnwrap(sent.httpBody)) as? [String: Any])
        XCTAssertEqual(body["planque_signatures"] as? [String: String], ["mine": "t=1,v1=m,d=dev"])
        _ = try await cloud.startDataExport(mine: nil, account: nil)
        let bare = try XCTUnwrap(StubProtocol.sent.last { $0.httpMethod == "POST" && $0.url?.path == "/v1/me/data-export" })
        let none = try XCTUnwrap(JSONSerialization.jsonObject(with: try XCTUnwrap(bare.httpBody)) as? [String: Any])
        XCTAssertNil(none["planque_signatures"])
    }

    /// An admin's tap carries `kiff_signature`: the device key's signature over exactly KIFF's `GET /v1/me/export` with an
    /// empty body (`kiff.request.v1`), as `t=…,v1=…`, verified here with the key's public half; no Face ID. A member, no
    /// account, or a key that can't sign: none, and the body leaves the key out.
    func testAnAdminsTapSignsKIFFsWholeAccountExportWithTheDeviceKey() async throws {
        let key = P256.Signing.PrivateKey()
        // Kept in a box: a global-actor closure mutating a captured var is refused in Swift 6.
        final class Signed { var messages: [Data] = [] }
        let signed = Signed()
        let sign: @MainActor (Data) throws -> String = { message in
            signed.messages.append(message)
            return try key.signature(for: message).derRepresentation.base64EncodedString()
        }
        let header = try XCTUnwrap(AppModel.kiffExportSignature(admin: true, tenant: "t_01", signedAt: "1765700000", signedBy: sign))
        let parts = header.split(separator: ",", maxSplits: 1).map(String.init)
        XCTAssertEqual(parts.first, "t=1765700000")
        let v1 = try XCTUnwrap(parts.last.flatMap { $0.hasPrefix("v1=") ? String($0.dropFirst(3)) : nil })
        let message = KIFFClient.requestMessage(tenant: "t_01", method: "GET", uri: "/v1/me/export", body: Data(), signedAt: "1765700000")
        XCTAssertEqual(signed.messages, [message], "exactly KIFF's export GET, once")
        let signature = try P256.Signing.ECDSASignature(derRepresentation: try XCTUnwrap(Data(base64Encoded: v1)))
        XCTAssertTrue(key.publicKey.isValidSignature(signature, for: message), "the device key over GET /v1/me/export, empty body")
        // A member, no account, or a key that can't sign: none.
        signed.messages = []
        XCTAssertNil(AppModel.kiffExportSignature(admin: false, tenant: "t_01", signedAt: "1", signedBy: sign))
        XCTAssertNil(AppModel.kiffExportSignature(admin: true, tenant: nil, signedAt: "1", signedBy: sign))
        XCTAssertNil(AppModel.kiffExportSignature(admin: true, tenant: "", signedAt: "1", signedBy: sign))
        XCTAssertEqual(signed.messages, [], "nothing signed for a member or with no account")
        XCTAssertNil(AppModel.kiffExportSignature(admin: true, tenant: "t_01", signedAt: "1", signedBy: { _ in throw ApprovalSigner.SignerError.notAuthenticated }))
        // tafs cloud gets it as `kiff_signature`, beside planque's proofs; left out when there's none.
        let cloud = stubbedCloud()
        StubProtocol.responses["POST /v1/me/data-export"] = (200, #"{"status":"preparing","at":"2026-12-08T17:00:00Z"}"#)
        _ = try await cloud.startDataExport(mine: "t=1,v1=m,d=dev", account: "t=1,v1=a,d=dev", kiff: header)
        let sent = try XCTUnwrap(StubProtocol.sent.last { $0.httpMethod == "POST" && $0.url?.path == "/v1/me/data-export" })
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: try XCTUnwrap(sent.httpBody)) as? [String: Any])
        XCTAssertEqual(body["kiff_signature"] as? String, header)
        XCTAssertEqual(body["planque_signatures"] as? [String: String], ["mine": "t=1,v1=m,d=dev", "account": "t=1,v1=a,d=dev"])
        _ = try await cloud.startDataExport(mine: "t=1,v1=m,d=dev", account: nil)
        let bare = try XCTUnwrap(StubProtocol.sent.last { $0.httpMethod == "POST" && $0.url?.path == "/v1/me/data-export" })
        let none = try XCTUnwrap(JSONSerialization.jsonObject(with: try XCTUnwrap(bare.httpBody)) as? [String: Any])
        XCTAssertFalse(none.keys.contains("kiff_signature"), "no key at all, not even null")
        XCTAssertFalse(StubProtocol.sent.contains { $0.url?.path == "/v1/me/export" }, "the phone never calls KIFF's export")
        // The tap signs it for an admin only, with the device key's confirmed signer (no Face ID), and sends it.
        let model = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/App/AppModel+DataExport.swift"), encoding: .utf8)
        XCTAssertTrue(model.contains("let kiffProof = Self.kiffExportSignature(admin: exportsAccount, tenant: kiffTenant, signedAt: SigningTime.next(), signedBy: planqueSigning())"))
        XCTAssertTrue(model.contains("let started = try await cloud.startDataExport(mine: proofs?.mine, account: proofs?.account, kiff: kiffProof)"))
    }

    /// The proofs are for planque's own export reads, signed by the device key: the person's own, and the account's only
    /// for an admin (KIFF's `account.export`).
    func testTheProofsAreForPlanquesExportReadsAndTheAccountsOnlyForAnAdmin() throws {
        let planque = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/KIFF/PlanqueClient.swift"), encoding: .utf8)
        XCTAssertTrue(planque.contains(#"let base = "/v1/accounts/\(escaped(tenant))/export""#))
        XCTAssertTrue(planque.contains(#"let mine = try await readProof(base + "/mine", signedBy: sign)"#))
        XCTAssertTrue(planque.contains("return (mine, account ? try await readProof(base, signedBy: sign) : nil)"))
        let model = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/App/AppModel+DataExport.swift"), encoding: .utf8)
        XCTAssertTrue(model.contains(#"Self.allows(kiffAccount?.capabilities, "account.export")"#))
        XCTAssertTrue(model.contains("planque.exportProofs(account: exportsAccount, signedBy: planqueSigning())"))
    }

    /// Settings and Delete account show Download my data only where tafs cloud offers it; the zip goes to a file, never
    /// into memory; the state goes with the session.
    func testTheRowTakesExportMyChatsPlaceOnlyWhereOffered() throws {
        let views = Self.repo.appendingPathComponent("ios/Tafs/Views")
        let row = try String(contentsOf: views.appendingPathComponent("DownloadMyDataView.swift"), encoding: .utf8)
        XCTAssertTrue(row.contains("if model.dataExportOn { DownloadMyDataSection() } else { ExportChatsSection() }"))
        let settings = try String(contentsOf: views.appendingPathComponent("SignInView.swift"), encoding: .utf8)
        XCTAssertFalse(settings.contains("ExportChatsSection()"), "Settings goes through YourDataSection")
        let delete = try String(contentsOf: views.appendingPathComponent("DeleteAccountView.swift"), encoding: .utf8)
        let first = try XCTUnwrap(delete.range(of: "YourDataSection()"))
        let goes = try XCTUnwrap(delete.range(of: "Section(Words.Settings.DeleteAccount.whatGoes)"))
        XCTAssertLessThan(first.lowerBound, goes.lowerBound, "first in Delete account, above what goes")
        let model = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/App/AppModel+DataExport.swift"), encoding: .utf8)
        XCTAssertTrue(model.contains("try await exportSession.download(from: $0)"), "streamed to a file, over the no-redirect session")
        XCTAssertTrue(model.contains("completionHandler(nil)"), "no redirect is followed")
        let app = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/App/AppModel.swift"), encoding: .utf8)
        XCTAssertEqual(app.components(separatedBy: "dataExport = nil; dataExportOn = false;").count - 1, 2, "both sign-outs forget it")
    }

    /// The zip lives under the export folder, so a sign-out (`removeOpenedFiles`) leaves no `tafs-data-*.zip` behind.
    func testSignOutLeavesNoDownloadedZip() throws {
        XCTAssertTrue(AppModel.dataExportFiles.path.hasPrefix(AppModel.exportedFiles.path))
        try FileManager.default.createDirectory(at: AppModel.dataExportFiles, withIntermediateDirectories: true)
        let zip = AppModel.dataExportFiles.appendingPathComponent("tafs-data-2026-12-08.zip")
        try Data("PK".utf8).write(to: zip)
        AppModel.removeOpenedFiles()
        XCTAssertFalse(FileManager.default.fileExists(atPath: zip.path))
        let left = (try? FileManager.default.contentsOfDirectory(atPath: FileManager.default.temporaryDirectory.path)) ?? []
        XCTAssertFalse(left.contains { $0.hasPrefix("tafs-data-") })
    }

    /// Ready with no usable size reads Ready, never a dangling separator, as Android, the Mac, Linux and Windows do.
    func testReadyWithNoSizeReadsReady() {
        let english = Words.Export.downloadReady(size: "")
        XCTAssertTrue(english.contains("\u{00B7}") || english.contains(" "), "the line has a separator to trim")
        XCTAssertEqual(TafsCloud.DataExport.readyLine(size: ""), english.trimmingCharacters(in: CharacterSet(charactersIn: " \u{00A0}\u{00B7}")))
        XCTAssertFalse(TafsCloud.DataExport.readyLine(size: "").hasSuffix("\u{00B7}"))
        XCTAssertFalse(TafsCloud.DataExport.readyLine(size: "").isEmpty)
        XCTAssertEqual(TafsCloud.DataExport.readyLine(size: "12.4 MB"), Words.Export.downloadReady(size: "12.4 MB"))
        XCTAssertEqual(DownloadMyDataSection.size(-1), "", "a negative size gives no size")
        XCTAssertEqual(DownloadMyDataSection.size(nil), "")
    }

    /// The zip is named for the day of the tap that made it, else today.
    func testTheZipIsNamedForTheTapsDay() {
        let noon = "2026-12-03T12:00:00Z"
        let expected = ISO8601DateFormatter.string(from: ISO8601DateFormatter().date(from: noon)!, timeZone: .current, formatOptions: [.withFullDate])
        XCTAssertEqual(AppModel.exportDay(noon), expected)
        let now = Date()
        XCTAssertEqual(AppModel.exportDay(nil, now: now), ISO8601DateFormatter.string(from: now, timeZone: .current, formatOptions: [.withFullDate]))
        XCTAssertEqual(AppModel.exportDay("not a date", now: now), AppModel.exportDay(nil, now: now))
        // tafs cloud's `at` carries milliseconds: a tap at 00:30 in Paris on 14 Dec is the 14th, whatever day it's saved.
        let paris = TimeZone(identifier: "Europe/Paris")!
        XCTAssertEqual(AppModel.exportDay("2026-12-13T23:30:00.000Z", now: Date(timeIntervalSince1970: 0), zone: paris), "2026-12-14")
        XCTAssertEqual(AppModel.exportDay("2026-12-13T23:30:00Z", now: Date(timeIntervalSince1970: 0), zone: paris), "2026-12-14")
    }

    /// A sign-out while the proofs are made, or while the zip downloads, leaves nothing: no start for the person before,
    /// and the downloaded file deleted, never moved or shown. A non-200 deletes it too.
    func testASignOutMidwayKeepsNothingOfThePersonBefore() throws {
        let model = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/App/AppModel+DataExport.swift"), encoding: .utf8)
        let start = try XCTUnwrap(model.range(of: "planque.exportProofs(account: exportsAccount, signedBy: planqueSigning())"))
        let guardAt = try XCTUnwrap(model.range(of: "guard gen == accountGeneration else { return nil }", range: start.upperBound..<model.endIndex))
        let post = try XCTUnwrap(model.range(of: "cloud.startDataExport(", range: start.upperBound..<model.endIndex))
        XCTAssertLessThan(guardAt.lowerBound, post.lowerBound, "checked before the POST")
        let download = try XCTUnwrap(model.range(of: "try await Self.exportDownload(link)"))
        let after = String(model[download.upperBound...])
        XCTAssertTrue(after.contains("guard gen == accountGeneration, (response as? HTTPURLResponse)?.statusCode == 200 else {\n                try? FileManager.default.removeItem(at: came)"))
        // Delete account's line follows what's offered.
        let delete = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Views/DeleteAccountView.swift"), encoding: .utf8)
        XCTAssertTrue(delete.contains("model.dataExportOn ? Words.Settings.DeleteAccount.downloadFirst : Words.Settings.DeleteAccount.exportFirst"))
    }

    /// A sign-out while the zip downloads, through the model: the download finishes for the person before, and nothing of
    /// it is kept (no `tafs-data-*` file) or handed back.
    /// A folder that can't be made (a plain file stands where it should be): the zip isn't left in its temporary
    /// file, and the row says why.
    func testAFolderThatCantBeWrittenLeavesNoTemporaryZip() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["GET /v1/me/data-export"] = (200, #"{"status":"ready","at":"2026-12-08T17:00:00Z","size":2,"url":"https://exports.test/z"}"#)
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let model = AppModel(signer: TwoKeySigner(), kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: URLSession(configuration: config)), cloud: cloud)
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        try? FileManager.default.removeItem(at: AppModel.exportedFiles)
        try FileManager.default.createDirectory(at: AppModel.exportedFiles, withIntermediateDirectories: true)
        try Data("x".utf8).write(to: AppModel.dataExportFiles)
        defer { try? FileManager.default.removeItem(at: AppModel.exportedFiles) }
        let kept = AppModel.exportDownload
        defer { AppModel.exportDownload = kept }
        var temp: URL?
        AppModel.exportDownload = { _ in
            let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            try Data("PK".utf8).write(to: file)
            temp = file
            return (file, HTTPURLResponse(url: URL(string: "https://exports.test/z")!, statusCode: 200, httpVersion: nil, headerFields: nil)!)
        }
        let got = await model.dataExportFile()
        XCTAssertNil(got.file)
        // The zip came, but this device couldn't put it in its place: said so, with the device's word, never "couldn't be prepared".
        XCTAssertEqual(got.why, Words.Export.downloadNotSaved(device: "\(ThisDevice.kind)"))
        let file = try XCTUnwrap(temp)
        XCTAssertFalse(FileManager.default.fileExists(atPath: file.path), "the temporary zip is deleted")
    }

    /// The zip's session follows no redirect: it's built with `NoRedirects`, and `NoRedirects` answers none.
    func testTheExportSessionFollowsNoRedirect() {
        XCTAssertTrue(AppModel.exportSession.delegate is NoRedirects)
        let from = URL(string: "https://exports.test/z")!
        let response = HTTPURLResponse(url: from, statusCode: 302, httpVersion: nil, headerFields: ["Location": "https://elsewhere.test/z"])!
        var answered: URLRequest?? = .none
        let task = URLSession(configuration: .ephemeral).dataTask(with: from)
        NoRedirects().urlSession(AppModel.exportSession, task: task, willPerformHTTPRedirection: response,
                                 newRequest: URLRequest(url: URL(string: "https://elsewhere.test/z")!)) { answered = .some($0) }
        task.cancel()
        XCTAssertNotNil(answered, "the delegate answered")
        XCTAssertNil(answered!, "no redirect is followed")
    }

    /// Save or Share after the download's 24 hours: the fresh read says `none`, so the row says it's no longer kept (and
    /// to start a new one), never "couldn't be prepared", and nothing is downloaded.
    /// tafs cloud's link lasts a minute, so a Save or Share tapped long after the ready row was drawn downloads from the link a
    /// fresh read gives at the tap, never the one the row was drawn with.
    func testALateSaveDownloadsTheFreshLinkNotTheRows() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["GET /v1/me/data-export"] = (200, #"{"status":"ready","at":"2026-12-08T17:00:00Z","size":2,"url":"https://exports.test/old"}"#)
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let model = AppModel(signer: TwoKeySigner(), kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: URLSession(configuration: config)), cloud: cloud)
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        // The row is drawn with the first link.
        await model.loadDataExport()
        XCTAssertEqual(model.dataExport?.url?.absoluteString, "https://exports.test/old")
        // Minutes later: tafs cloud now gives a new link for the same zip.
        StubProtocol.responses["GET /v1/me/data-export"] = (200, #"{"status":"ready","at":"2026-12-08T17:00:00Z","size":2,"url":"https://exports.test/new"}"#)
        let kept = AppModel.exportDownload
        defer { AppModel.exportDownload = kept }
        var asked: [String] = []
        AppModel.exportDownload = { link in
            asked.append(link.absoluteString)
            throw URLError(.notConnectedToInternet)
        }
        _ = await model.dataExportFile()
        XCTAssertEqual(asked, ["https://exports.test/new"], "only the fresh link is downloaded, never the row's")
    }

    func testASaveAfterTheDownloadIsGoneSaysItsNoLongerKept() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["GET /v1/me/data-export"] = (200, #"{"status":"none"}"#)
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let model = AppModel(signer: TwoKeySigner(), kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: URLSession(configuration: config)), cloud: cloud)
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        let kept = AppModel.exportDownload
        defer { AppModel.exportDownload = kept }
        var downloaded = false
        AppModel.exportDownload = { _ in
            downloaded = true
            throw URLError(.badURL)
        }
        let got = await model.dataExportFile()
        XCTAssertNil(got.file)
        XCTAssertEqual(got.why, Words.Export.downloadGone)
        XCTAssertNotEqual(got.why, Words.Export.downloadFailed, "it was prepared: it's gone, not failed")
        XCTAssertFalse(downloaded, "nothing is downloaded")
    }

    /// A download that stops (no connection) or isn't answered with the zip (a link run out, any non-200) says the data didn't
    /// download, and to check the connection: it was prepared, so never "couldn't be prepared".
    func testADownloadThatStopsSaysSoNotCouldntBePrepared() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["GET /v1/me/data-export"] = (200, #"{"status":"ready","at":"2026-12-08T17:00:00Z","size":2,"url":"https://exports.test/z"}"#)
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let model = AppModel(signer: TwoKeySigner(), kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: URLSession(configuration: config)), cloud: cloud)
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        let kept = AppModel.exportDownload
        defer { AppModel.exportDownload = kept }
        // No connection: the download throws.
        AppModel.exportDownload = { _ in throw URLError(.notConnectedToInternet) }
        let stopped = await model.dataExportFile()
        XCTAssertNil(stopped.file)
        XCTAssertEqual(stopped.why, Words.Export.downloadStopped)
        // A link run out: a 403, not the zip. Its temporary file is deleted.
        var temp: URL?
        AppModel.exportDownload = { _ in
            let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            try Data("no".utf8).write(to: file)
            temp = file
            return (file, HTTPURLResponse(url: URL(string: "https://exports.test/z")!, statusCode: 403, httpVersion: nil, headerFields: nil)!)
        }
        let refused = await model.dataExportFile()
        XCTAssertNil(refused.file)
        XCTAssertEqual(refused.why, Words.Export.downloadStopped)
        XCTAssertFalse(FileManager.default.fileExists(atPath: try XCTUnwrap(temp).path), "the temporary file is deleted")
        XCTAssertNotEqual(refused.why, Words.Export.downloadFailed, "it was prepared")
    }

    func testASignOutWhileTheZipDownloadsKeepsNothing() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["GET /v1/me/data-export"] = (200, #"{"status":"ready","at":"2026-12-08T17:00:00Z","size":2,"url":"https://exports.test/z"}"#)
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let model = AppModel(signer: TwoKeySigner(), kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session), cloud: cloud)
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        try? FileManager.default.removeItem(at: AppModel.exportedFiles)
        let kept = AppModel.exportDownload
        defer { AppModel.exportDownload = kept }
        AppModel.exportDownload = { _ in
            let temp = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            try Data("PK".utf8).write(to: temp)
            // The person signs out while it comes.
            await MainActor.run { model.forgetSession() }
            return (temp, HTTPURLResponse(url: URL(string: "https://exports.test/z")!, statusCode: 200, httpVersion: nil, headerFields: nil)!)
        }
        let got = await model.dataExportFile()
        XCTAssertNil(got.file)
        XCTAssertNil(got.why, "nothing is said to the next person")
        let left = (try? FileManager.default.contentsOfDirectory(atPath: AppModel.dataExportFiles.path)) ?? []
        XCTAssertFalse(left.contains { $0.hasPrefix("tafs-data-") })
    }

    /// A Download my data tap with no connection never reached tafs cloud, so it says the shared offline line, never that the
    /// data couldn't be prepared; a timeout reads the state again first; a refusal keeps tafs cloud's words, and anything
    /// else says it couldn't be prepared.
    @MainActor
    func testATapWithNoConnectionSaysItDidntReachTheServer() {
        XCTAssertEqual(AppModel.exportStartWords(URLError(.notConnectedToInternet)), Words.Error.offline)
        XCTAssertEqual(AppModel.exportStartWords(URLError(.cannotConnectToHost)), Words.Error.offline)
        // A timeout or a connection lost midway may have reached tafs cloud: nil, so the state is read again first.
        XCTAssertNil(AppModel.exportStartWords(URLError(.timedOut)))
        XCTAssertNil(AppModel.exportStartWords(URLError(.networkConnectionLost)))
        XCTAssertEqual(AppModel.exportStartWords(URLError(.badServerResponse)), Words.Export.downloadFailed)
        XCTAssertEqual(AppModel.exportStartWords(CocoaError(.fileReadUnknown)), Words.Export.downloadFailed)
        // A refusal with no words of tafs cloud's: an expired session says it's signed out, a right not held says so.
        XCTAssertEqual(AppModel.exportStartWords(TafsCloud.CloudError(status: 401, message: "KIFF did not accept this sign-in")), Words.Error.youreSignedOut)
        XCTAssertEqual(AppModel.exportStartWords(TafsCloud.CloudError(status: 403, message: "no")), Words.Error.notAllowed)
        XCTAssertEqual(AppModel.exportStartWords(TafsCloud.CloudError(status: 410, message: "gone")), Words.Export.downloadFailed)
    }

    /// Signed out elsewhere while the zip is preparing: the next read is refused (401), so the row says "You're signed
    /// out" under it, and the reads stop, as Linux and Windows say it. A read that only failed keeps reading.
    func testAReadRefusedWhilePreparingSaysSignedOutAndStops() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["GET /v1/me/data-export"] = (200, #"{"status":"preparing","at":"2026-12-08T17:00:00Z"}"#)
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let model = AppModel(signer: TwoKeySigner(), kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: URLSession(configuration: config)), cloud: cloud)
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        let first = await model.loadDataExport()
        XCTAssertNil(first)
        XCTAssertEqual(model.dataExport?.status, .preparing)
        // The session is gone: tafs cloud's answer, with no words (runtime/src/cloud/export.ts).
        StubProtocol.responses["GET /v1/me/data-export"] = (401, #"{"error":"KIFF did not accept this sign-in"}"#)
        let refused = await model.loadDataExport()
        XCTAssertEqual(refused, Words.Error.youreSignedOut)
        XCTAssertEqual(model.dataExport?.status, .preparing, "what was shown stays")
        // The follow stops at that read, with the why, and doesn't read again with the refused session.
        let reads = StubProtocol.sent.filter { $0.url?.path == "/v1/me/data-export" }.count
        // Bounded: a follow that didn't stop would read every 5 s for ever, so it's cancelled after 15 s and fails here.
        let follow = Task { @MainActor in await model.followDataExport() }
        let bound = Task { try? await Task.sleep(nanoseconds: 15_000_000_000); follow.cancel() }
        let followed = await follow.value
        bound.cancel()
        XCTAssertEqual(followed, Words.Error.youreSignedOut)
        XCTAssertEqual(StubProtocol.sent.filter { $0.url?.path == "/v1/me/data-export" }.count, reads + 1, "one read, then it stops")
        // Only a refusal stops it: a read that only failed, or a server error, gives no why.
        XCTAssertNil(AppModel.exportReadRefused(URLError(.timedOut)))
        XCTAssertNil(AppModel.exportReadRefused(TafsCloud.CloudError(status: 500, message: "x")))
        XCTAssertEqual(AppModel.exportReadRefused(TafsCloud.CloudError(status: 403, message: "no")), Words.Error.notAllowed)
    }

    /// Save at a moment the fresh read fails: the row's earlier Ready link is never fetched. A refusal says its words, and a
    /// read with no answer says it's on our side (as Linux, Windows and Android).
    func testASaveWhoseFreshReadFailsFetchesNoEarlierLink() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["GET /v1/me/data-export"] = (200, #"{"status":"ready","at":"2026-12-08T17:00:00Z","size":2,"url":"https://exports.test/old"}"#)
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let model = AppModel(signer: TwoKeySigner(), kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: URLSession(configuration: config)), cloud: cloud)
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        await model.loadDataExport()
        XCTAssertEqual(model.dataExport?.url?.absoluteString, "https://exports.test/old")
        let kept = AppModel.exportDownload
        defer { AppModel.exportDownload = kept }
        var asked: [String] = []
        AppModel.exportDownload = { link in asked.append(link.absoluteString); throw URLError(.notConnectedToInternet) }
        // The session is refused at the tap: its words, and nothing fetched.
        StubProtocol.responses["GET /v1/me/data-export"] = (401, #"{"error":"KIFF did not accept this sign-in"}"#)
        let refused = await model.dataExportFile()
        XCTAssertNil(refused.file)
        XCTAssertEqual(refused.why, Words.Error.youreSignedOut)
        // No answer at the tap (a 5xx): on our side, and nothing fetched.
        StubProtocol.responses["GET /v1/me/data-export"] = (503, "")
        let failed = await model.dataExportFile()
        XCTAssertNil(failed.file)
        XCTAssertEqual(failed.why, Words.Error.ours)
        XCTAssertEqual(asked, [], "the earlier read's link is never fetched")
        // Offline at the tap: it didn't reach the server, as the start says, never "on our side".
        XCTAssertEqual(AppModel.exportTapWords(URLError(.notConnectedToInternet)), Words.Error.offline)
        XCTAssertEqual(AppModel.exportTapWords(URLError(.timedOut)), Words.Error.ours)
        XCTAssertEqual(AppModel.exportTapWords(TafsCloud.CloudError(status: 403, message: "no")), Words.Error.notAllowed)
    }
}
