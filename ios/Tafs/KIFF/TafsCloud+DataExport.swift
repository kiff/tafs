import Foundation

/// Download my data (docs/data.md, design/download-my-data-mockup): one .zip of what tafs, KIFF and planque keep about the
/// person, built by tafs cloud after the tap and kept 24 hours for them alone. `GET` reads its state; `POST` starts it.
extension TafsCloud {
    struct DataExport: Equatable {
        enum Status: String { case none, preparing, ready, failed }
        var status: Status
        var at: String? = nil
        /// The zip's size in bytes, once ready.
        var size: Int? = nil
        /// A minute's link for this person's session alone, once ready: read again for each Save or Share.
        var url: URL? = nil

        /// Read leniently: an unknown status is none, and ready counts only with an https link (else it reads failed,
        /// so the person can start again rather than wait on a link that won't come). A size that's a boolean or below
        /// zero is left out, as Android's: the line then reads "Ready" with no size.
        static func read(_ data: Data) -> DataExport {
            guard let o = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return DataExport(status: .none) }
            let status = (o["status"] as? String).flatMap(Status.init(rawValue:)) ?? .none
            let at = o["at"] as? String
            let size = (o["size"] as? NSNumber).flatMap { CFGetTypeID($0) == CFBooleanGetTypeID() ? nil : $0.intValue }.flatMap { $0 >= 0 ? $0 : nil }
            guard status == .ready else { return DataExport(status: status, at: at) }
            // https to a host, and no user or password in the link: tafs cloud refuses one too; nothing here sends one on.
            guard let s = o["url"] as? String, let url = URL(string: s), url.scheme == "https", url.host != nil,
                  url.user == nil, url.password == nil else {
                return DataExport(status: .failed, at: at)
            }
            return DataExport(status: .ready, at: at, size: size, url: url)
        }

        /// The ready line: "Ready · {size}" with the size as the phone draws it, or, with no usable size, the same line
        /// with the size left out and its separator trimmed, so it reads "Ready" as on Android, the Mac, Linux and Windows,
        /// never a dangling "·".
        static func readyLine(size: String) -> String {
            guard !size.isEmpty else { return Words.Export.downloadReady(size: "").trimmingCharacters(in: CharacterSet(charactersIn: " \u{00A0}\u{00B7}")) }
            return Words.Export.downloadReady(size: size)
        }
    }

    /// The person's download as tafs cloud keeps it; nil where it's off (404 `data_export_off`, or a tafs cloud from
    /// before it), so the app keeps Export my chats.
    func dataExport() async throws -> DataExport? {
        do {
            return DataExport.read(try await sendData("GET", "/v1/me/data-export", body: Optional<[String: String]>.none))
        } catch let error as CloudError where error.status == 404 {
            return nil
        }
    }

    private struct DataExportStart: Encodable {
        struct Signatures: Encodable { let mine: String?; let account: String? }
        let planque_signatures: Signatures?
        /// This phone's device-key signature over KIFF's `GET /v1/me/export`, for an admin only: tafs cloud passes it to
        /// KIFF as it came, for the account's part. Left out when there's none.
        let kiff_signature: String?
    }

    /// Starts it, or answers the one already preparing. `mine` and `account` are this phone's device-key proofs for
    /// planque's own export reads (`account` only for an admin); without `mine`, planque's part is left out and the
    /// zip's README says so. `kiff` is the device key's signature over KIFF's whole-account export, for an admin only
    /// (`AppModel.kiffExportSignature`); without it, KIFF's account part is left out and the README says so.
    func startDataExport(mine: String?, account: String?, kiff: String? = nil) async throws -> DataExport? {
        let signatures = mine == nil && account == nil ? nil : DataExportStart.Signatures(mine: mine, account: account)
        do {
            return DataExport.read(try await sendData("POST", "/v1/me/data-export", body: DataExportStart(planque_signatures: signatures, kiff_signature: kiff)))
        } catch let error as CloudError where error.status == 404 {
            return nil
        }
    }
}
