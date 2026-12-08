import Foundation

/// Download my data (design/download-my-data-mockup): Settings' row reads the state, a tap starts it with this phone's
/// device-key proofs for planque's part, a preparing download is read again while the row shows, and Save or Share
/// fetch a fresh one-minute link and stream the .zip to a file (never into memory: it can be hundreds of MB).
extension AppModel {
    /// How often a preparing download is read again while its row is on screen.
    nonisolated static let dataExportPoll: UInt64 = 5_000_000_000

    /// Whether this person also gets the account's part (KIFF's `account.export`, as KIFF's own export).
    var exportsAccount: Bool { Self.allows(kiffAccount?.capabilities, "account.export") }

    /// Reads the state. A failed read keeps what was shown.
    func loadDataExport() async {
        guard mode == .kiff else { return }
        let gen = accountGeneration
        do {
            let read = try await cloud.dataExport()
            guard gen == accountGeneration else { return }
            dataExportOn = read != nil
            dataExport = read
        } catch {}
    }

    /// The tap: planque's proofs signed by the device key (none if planque can't be signed for; the zip says so), then
    /// tafs cloud starts it, or answers the one already preparing. The why when it couldn't start.
    func startDataExport() async -> String? {
        guard mode == .kiff else { return nil }
        let gen = accountGeneration
        planque.tenant = kiffTenant
        let proofs = try? await planque.exportProofs(account: exportsAccount, signedBy: planqueSigning())
        do {
            let started = try await cloud.startDataExport(mine: proofs?.mine, account: proofs?.account)
            guard gen == accountGeneration else { return nil }
            dataExportOn = started != nil
            dataExport = started
            return nil
        } catch {
            guard gen == accountGeneration else { return nil }
            return (error as? TafsCloud.CloudError)?.words ?? Words.Export.downloadFailed
        }
    }

    /// While the row shows a preparing download, it's read again every few seconds until it's ready or failed.
    func followDataExport() async {
        while dataExport?.status == .preparing, !Task.isCancelled {
            try? await Task.sleep(nanoseconds: Self.dataExportPoll)
            guard !Task.isCancelled else { return }
            await loadDataExport()
        }
    }

    /// The zip as a file for Save or Share: a fresh link read first (each lasts a minute), then downloaded to a
    /// temporary file named for the day. Nil, with the why, when it can't be had now.
    func dataExportFile() async -> (file: URL?, why: String?) {
        let gen = accountGeneration
        await loadDataExport()
        guard gen == accountGeneration, let link = dataExport?.url else { return (nil, Words.Export.downloadFailed) }
        do {
            let (temp, response) = try await URLSession.shared.download(from: link)
            guard (response as? HTTPURLResponse)?.statusCode == 200 else { return (nil, Words.Export.downloadFailed) }
            let day = ISO8601DateFormatter.string(from: Date(), timeZone: .current, formatOptions: [.withFullDate])
            let named = FileManager.default.temporaryDirectory.appendingPathComponent("tafs-data-\(day).zip")
            try? FileManager.default.removeItem(at: named)
            try FileManager.default.moveItem(at: temp, to: named)
            return (named, nil)
        } catch {
            return (nil, Words.Export.downloadFailed)
        }
    }
}
