import SwiftUI
import UIKit

/// Download my data (design/download-my-data-mockup, frame 1): where tafs cloud offers it, this row takes Export my
/// chats' place, in Settings and first in Delete account. A tap starts it; it says it's preparing, and the person can
/// leave; ready, it gives its size with Save and Share. A preparing download is read again while the row shows.
struct DownloadMyDataSection: View {
    @EnvironmentObject private var model: AppModel
    @State private var starting = false
    @State private var fetching = false
    @State private var why: String?
    @State private var share: SharedFiles?
    @State private var save: SharedFiles?

    var body: some View {
        Section {
            // The frame keeps the row's title and what it carries; the state goes under them.
            let status = model.dataExport?.status ?? TafsCloud.DataExport.Status.none
            VStack(alignment: .leading, spacing: 4) {
                Text(Words.Export.downloadRow).scaledFont(16, weight: .semibold).foregroundColor(Theme.ink)
                Text(Words.Export.downloadAbout).scaledFont(13).foregroundColor(Theme.soft)
            }
            .accessibilityElement(children: .combine)
            switch status {
            case .preparing:
                HStack(spacing: 10) {
                    ProgressView()
                    Text(Words.Export.downloadPreparing).scaledFont(14).foregroundColor(Theme.dim)
                }
                .accessibilityIdentifier("download-preparing")
                Text(Words.Export.downloadLeave).scaledFont(13).foregroundColor(Theme.dim)
            case .ready:
                Text(TafsCloud.DataExport.readyLine(size: Self.size(model.dataExport?.size)))
                    .scaledFont(14, weight: .semibold).foregroundColor(Theme.ok)
                    .accessibilityIdentifier("download-ready")
                HStack(spacing: 16) {
                    Button(Words.Common.save) { fetch { save = $0 } }
                        .accessibilityIdentifier("download-save")
                    Button(Words.Files.share) { fetch { share = $0 } }
                        .accessibilityIdentifier("download-share")
                    if fetching { ProgressView() }
                }
                .buttonStyle(.borderless)
                .disabled(fetching)
                Text(Words.Export.downloadKept).scaledFont(13).foregroundColor(Theme.dim)
            case .failed:
                Text(Words.Export.downloadFailed).scaledFont(13).foregroundColor(Theme.no).accessibilityIdentifier("download-failed")
                Button(Words.Common.tryAgain) { start() }.disabled(starting)
            case .none:
                Button(Words.Export.downloadRow) { start() }
                    .disabled(starting)
                    .accessibilityIdentifier("download-my-data")
            }
            if let why {
                Text(why).scaledFont(13).foregroundColor(Theme.no).accessibilityIdentifier("download-why")
            }
        }
        .sheet(item: $share) { ShareSheet(items: $0.urls).ignoresSafeArea() }
        .sheet(item: $save) { SaveSheet(urls: $0.urls).ignoresSafeArea() }
        // A read refused while preparing says why under the row ("You're signed out…"), and the reads stop.
        .task(id: model.dataExport?.status) { if let refused = await model.followDataExport() { why = refused } }
    }

    private func start() {
        guard !starting else { return }
        starting = true
        why = nil
        Task {
            why = await model.startDataExport()
            starting = false
        }
    }

    /// A fresh link, then the file, then the sheet: Save's or Share's.
    private func fetch(_ open: @escaping (SharedFiles) -> Void) {
        guard !fetching else { return }
        fetching = true
        why = nil
        let gen = model.accountGeneration
        Task {
            let got = await model.dataExportFile()
            fetching = false
            // Signed out meanwhile: nothing opens for the next person.
            guard gen == model.accountGeneration else { return }
            if let file = got.file { open(SharedFiles(urls: [file])) } else { why = got.why }
        }
    }

    /// The zip's size as the system writes a file's (e.g. "12.4 MB"); empty when tafs cloud didn't say.
    static func size(_ bytes: Int?) -> String {
        guard let bytes, bytes >= 0 else { return "" }
        return ByteCountFormatter.string(fromByteCount: Int64(bytes), countStyle: .file)
    }
}

/// Settings' data row: Download my data where tafs cloud offers it, else Export my chats as before.
struct YourDataSection: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        Group {
            if model.dataExportOn { DownloadMyDataSection() } else { ExportChatsSection() }
        }
        .task { await model.loadDataExport() }
    }
}

/// The system's save sheet, for files: the person picks where they go.
struct SaveSheet: UIViewControllerRepresentable {
    let urls: [URL]

    func makeUIViewController(context: Context) -> UIDocumentPickerViewController {
        UIDocumentPickerViewController(forExporting: urls, asCopy: true)
    }

    func updateUIViewController(_ controller: UIDocumentPickerViewController, context: Context) {}
}
