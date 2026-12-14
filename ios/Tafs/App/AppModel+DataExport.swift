import Foundation

/// Download my data (design/download-my-data-mockup): Settings' row reads the state, a tap starts it with this phone's
/// device-key proofs for planque's part, a preparing download is read again while the row shows, and Save or Share
/// fetch a fresh one-minute link and stream the .zip to a file (never into memory: it can be hundreds of MB).
extension AppModel {
    /// How often a preparing download is read again while its row is on screen.
    nonisolated static let dataExportPoll: UInt64 = 5_000_000_000

    /// Where the downloaded zip goes: inside `exportedFiles`, which sign-out removes.
    static var dataExportFiles: URL { exportedFiles.appendingPathComponent("data", isDirectory: true) }

    /// The session for the zip: it follows no redirect.
    nonisolated static let exportSession = URLSession(configuration: .ephemeral, delegate: NoRedirects(), delegateQueue: nil)

    /// How the zip is fetched to a temporary file: the no-redirect session; tests stand in for it.
    static var exportDownload: (URL) async throws -> (URL, URLResponse) = { try await exportSession.download(from: $0) }

    /// The zip's day for its name: the day of the tap that made it (tafs cloud's `at`), else today, in the phone's zone.
    nonisolated static func exportDay(_ at: String?, now: Date = Date(), zone: TimeZone = .current) -> String {
        // tafs cloud sends milliseconds (`2026-12-13T23:30:00.000Z`): read with fractions first, then without, as the app's
        // other readers of its times do. A default formatter takes no fraction, and the zip got the save's day.
        let fraction = ISO8601DateFormatter()
        fraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let plain = ISO8601DateFormatter()
        let when = at.flatMap { fraction.date(from: $0) ?? plain.date(from: $0) } ?? now
        return ISO8601DateFormatter.string(from: when, timeZone: zone, formatOptions: [.withFullDate])
    }

    /// Whether this person also gets the account's part (KIFF's `account.export`, as KIFF's own export).
    var exportsAccount: Bool { Self.allows(kiffAccount?.capabilities, "account.export") }

    /// Reads the state. A failed read keeps what was shown; a session tafs cloud refused (401, 403) also gives its why, as
    /// Linux and Windows say it under the row.
    @discardableResult
    func loadDataExport() async -> String? {
        guard mode == .kiff else { return nil }
        let gen = accountGeneration
        do {
            let read = try await cloud.dataExport()
            guard gen == accountGeneration else { return nil }
            dataExportOn = read != nil
            dataExport = read
            return nil
        } catch {
            guard gen == accountGeneration, let refused = Self.exportReadRefused(error) else { return nil }
            return refused
        }
    }

    /// What Save or Share says when the read at its tap fails: a refusal's words; offline where nothing was sent (as the start
    /// says it); anything else on our side (`error.ours`, as Linux, Windows and Android).
    static func exportTapWords(_ error: Error) -> String {
        if let refused = exportReadRefused(error) { return refused }
        if let e = error as? URLError, exportNeverSent.contains(e.code) { return Words.Error.offline }
        return Words.Error.ours
    }

    /// A state read tafs cloud refused for the session or the right: its words, else the plain ones for 401 and 403.
    /// Anything else (no connection, a timeout, a server error) is nil: the row keeps what it showed and reads again.
    static func exportReadRefused(_ error: Error) -> String? {
        guard let refused = error as? TafsCloud.CloudError, [401, 403].contains(refused.status) else { return nil }
        return refused.words ?? PlainError.words(status: refused.status)
    }

    /// The tap: planque's proofs signed by the device key (none if planque can't be signed for; the zip says so), then
    /// tafs cloud starts it, or answers the one already preparing. The why when it couldn't start.
    func startDataExport() async -> String? {
        guard mode == .kiff else { return nil }
        let gen = accountGeneration
        planque.tenant = kiffTenant
        let proofs = try? await planque.exportProofs(account: exportsAccount, signedBy: planqueSigning())
        let kiffProof = Self.kiffExportSignature(admin: exportsAccount, tenant: kiffTenant, signedAt: SigningTime.next(), signedBy: { [kiff] in guard let s = kiff.approvalSigner else { throw ApprovalSigner.SignerError.notAuthenticated }; return try s($0) })
        // Signed out while the proofs were made: nothing is started for the person before.
        guard gen == accountGeneration else { return nil }
        do {
            let started = try await cloud.startDataExport(mine: proofs?.mine, account: proofs?.account, kiff: kiffProof)
            guard gen == accountGeneration else { return nil }
            dataExportOn = started != nil
            dataExport = started
            return nil
        } catch {
            guard gen == accountGeneration else { return nil }
            if let words = Self.exportStartWords(error) { return words }
            // A timeout or a connection lost midway: the start may have reached tafs cloud. Its state read again says;
            // preparing shows as preparing, and otherwise it didn't reach the server.
            await loadDataExport()
            guard gen == accountGeneration else { return nil }
            return dataExport?.status == .preparing ? nil : Words.Error.offline
        }
    }

    /// KIFF's whole-account export, for an admin (`account.export`) only: this phone's device-key signature over exactly
    /// `GET /v1/me/export` with an empty body (`kiff.request.v1`), as `t=…,v1=…`, as Android's. No Face ID: exporting
    /// approves nothing, as planque's read proofs. tafs cloud passes it to KIFF as it came; the phone never calls KIFF's
    /// export itself. Nil for a member, with no account, or when the device key can't sign: KIFF's part is then left out.
    static let kiffExportPath = "/v1/me/export/mine"
    static func kiffExportSignature(admin: Bool, tenant: String?, signedAt: String, signedBy sign: @MainActor (Data) throws -> String) -> String? {
        guard let tenant, !tenant.isEmpty else { return nil }
        let message = KIFFClient.requestMessage(tenant: tenant, method: "GET", uri: kiffExportPath, body: Data(), signedAt: signedAt)
        let signature = (try? sign(message)) ?? ""
        return "t=\(signedAt),v1=\(signature)"
    }

    /// The network failures where nothing was sent: no connection, no address, no way to the host. A timeout or a
    /// connection lost midway may come after tafs cloud has the start, so they aren't here.
    static let exportNeverSent: Set<URLError.Code> = [.notConnectedToInternet, .cannotFindHost, .dnsLookupFailed,
                                                      .cannotConnectToHost, .dataNotAllowed, .internationalRoamingOff,
                                                      .secureConnectionFailed]

    /// What a Download my data tap that didn't start says: tafs cloud's own words for a refusal; where nothing was sent, the
    /// shared offline line (nothing is being prepared or failed); a timeout or a connection lost midway, nil: the start may
    /// have reached tafs cloud, so its state is read again first; anything else, that the data couldn't be prepared.
    static func exportStartWords(_ error: Error) -> String? {
        // A refusal with no words of tafs cloud's: an expired session (401) or a right not held (403) says so plainly.
        if let refused = error as? TafsCloud.CloudError {
            return refused.words ?? ([401, 403].contains(refused.status) ? PlainError.words(status: refused.status) : Words.Export.downloadFailed)
        }
        guard let e = error as? URLError else { return Words.Export.downloadFailed }
        if exportNeverSent.contains(e.code) { return Words.Error.offline }
        if e.code == .timedOut || e.code == .networkConnectionLost { return nil }
        return Words.Export.downloadFailed
    }

    /// While the row shows a preparing download, it's read again every few seconds until it's ready or failed. A read
    /// tafs cloud refused stops it, with the why for the row: the session is gone, so reading again with it says nothing.
    func followDataExport() async -> String? {
        while dataExport?.status == .preparing, !Task.isCancelled {
            try? await Task.sleep(nanoseconds: Self.dataExportPoll)
            guard !Task.isCancelled else { return nil }
            if let why = await loadDataExport() { return why }
        }
        return nil
    }

    /// The zip as a file for Save or Share: a fresh link read first (each lasts a minute), then downloaded to a
    /// temporary file named for the day. Nil, with the why, when it can't be had now.
    func dataExportFile() async -> (file: URL?, why: String?) {
        let gen = accountGeneration
        // The link comes only from a read made at this tap: one that fails says why, and the earlier read's link, which may
        // have run out or be for a session tafs cloud now refuses, is never fetched (as Linux, Windows and Android).
        let fresh: TafsCloud.DataExport?
        do {
            fresh = try await cloud.dataExport()
        } catch {
            guard gen == accountGeneration else { return (nil, Words.Export.downloadFailed) }
            return (nil, Self.exportTapWords(error))
        }
        guard gen == accountGeneration else { return (nil, Words.Export.downloadFailed) }
        dataExportOn = fresh != nil
        dataExport = fresh
        // tafs cloud has none now: the 24 hours the row promised are over (or it was never made). It was prepared, so it's
        // not "couldn't be prepared": it's no longer kept, and a new one starts from the row (shared `export.download_gone`).
        if dataExport?.status == TafsCloud.DataExport.Status.none { return (nil, Words.Export.downloadGone) }
        guard let link = dataExport?.url else { return (nil, Words.Export.downloadFailed) }
        let tapped = dataExport?.at
        // The zip once it's here, until it's at its place: whatever stops it on the way, it's deleted, never left in a
        // temporary file outside the folder the sign-outs remove.
        // The zip's download: one that stops (no connection, a timeout, a link run out) or isn't answered with it says so
        // (`download_stopped`); it was prepared, so never "couldn't be prepared".
        let temp: URL
        do {
            // Only the link tafs cloud gave: a redirect isn't followed (as Android's fetch), so it never leaves https.
            let (came, response) = try await Self.exportDownload(link)
            temp = came
            // Signed out while it came, or not the zip: it's deleted, never kept or shown to the person after.
            guard gen == accountGeneration, (response as? HTTPURLResponse)?.statusCode == 200 else {
                try? FileManager.default.removeItem(at: came)
                return (nil, gen == accountGeneration ? Words.Export.downloadStopped : nil)
            }
        } catch {
            return (nil, gen == accountGeneration ? Words.Export.downloadStopped : nil)
        }
        var arrived: URL? = temp
        // Then into its place: a file that can't be written there says this device couldn't save it (`download_not_saved`).
        do {
            let day = Self.exportDay(tapped)
            // Under the export folder, which both sign-outs remove (`removeOpenedFiles`): the person's data never stays
            // on the phone after them.
            try FileManager.default.createDirectory(at: Self.dataExportFiles, withIntermediateDirectories: true)
            let named = Self.dataExportFiles.appendingPathComponent("tafs-data-\(day).zip")
            try? FileManager.default.removeItem(at: named)
            try FileManager.default.moveItem(at: temp, to: named)
            arrived = nil
            return (named, nil)
        } catch {
            if let arrived { try? FileManager.default.removeItem(at: arrived) }
            return (nil, gen == accountGeneration ? Words.Export.downloadNotSaved(device: "\(ThisDevice.kind)") : nil)
        }
    }
}

/// Refuses every redirect: the download comes from the one link tafs cloud gave, or not at all.
final class NoRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
