import QuickLook
import SwiftUI
import UniformTypeIdentifiers
import PhotosUI
import UIKit

// Files a person attaches to a message (kiff/tafs#209): the paperclip in both message bars,
// the tray above the box, and the files in the thread, opened full size.

/// The paperclip: take a photo, choose photos, or choose a file. Each file goes up as soon
/// as it's picked, and waits in the tray for the message.
struct AttachButton: View {
    @EnvironmentObject private var model: AppModel
    /// The chat the files are for: a taf's id, or `AppModel.setupFiles`.
    let key: String
    @State private var choosingPhotos = false
    @State private var photos: [PhotosPickerItem] = []
    @State private var choosingFile = false
    @State private var takingPhoto = false

    var body: some View {
        let room = max(0, FilePrep.perMessage - model.files(key).count)
        Menu {
            if UIImagePickerController.isSourceTypeAvailable(.camera) {
                Button { takingPhoto = true } label: { Label(Words.Chat.File.takePhoto, systemImage: "camera") }
            }
            Button { choosingPhotos = true } label: { Label(Words.Chat.File.choosePhotos, systemImage: "photo.on.rectangle") }
            Button { choosingFile = true } label: { Label(Words.Chat.File.chooseFile, systemImage: "doc") }
        } label: {
            Image(systemName: "paperclip")
                .font(.system(size: 17, weight: .semibold))
                .foregroundColor(Theme.ink)
                .frame(width: 40, height: 40)
                .background(Theme.panel)
                .overlay(Circle().stroke(Theme.line))
                .clipShape(Circle())
        }
        .disabled(room == 0)
        .accessibilityLabel(room == 0 ? Words.Chat.File.attachFull(count: FilePrep.perMessage) : Words.Chat.File.attach)
        .photosPicker(isPresented: $choosingPhotos, selection: $photos, maxSelectionCount: max(room, 1), matching: .images)
        .onChange(of: photos) { picked in
            guard !picked.isEmpty else { return }
            photos = []
            for (n, item) in picked.enumerated() {
                Task {
                    guard let data = try? await item.loadTransferable(type: Data.self) else {
                        model.refuseFile(FileProblem(message: Words.Attachment.photoCouldNotRead), in: key)
                        return
                    }
                    await add { try FilePrep.photo(data, name: Words.Attachment.photoNumbered(n: "\(n + 1)")) }
                }
            }
        }
        .fileImporter(isPresented: $choosingFile, allowedContentTypes: FilePrep.pickable, allowsMultipleSelection: true) { result in
            guard case .success(let urls) = result else { return }
            for url in urls.prefix(room) {
                Task { await add { try Self.read(url) } }
            }
        }
        .sheet(isPresented: $takingPhoto) {
            CameraPicker { image in
                Task { await add { try FilePrep.photo(image, name: Words.Attachment.photo) } }
            }
            .ignoresSafeArea()
        }
    }

    private func add(_ prepare: () throws -> PreparedFile) async {
        do {
            await model.attach(try prepare(), to: key)
        } catch {
            model.refuseFile(error, in: key)
        }
    }

    /// A file from Files: read while its security scope is open.
    static func read(_ url: URL) throws -> PreparedFile {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        let type = (try? url.resourceValues(forKeys: [.contentTypeKey]).contentType) ?? UTType(filenameExtension: url.pathExtension) ?? .data
        let size = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
        let name = url.lastPathComponent
        // Over every limit: refused before it's read into memory.
        if size > 25 << 20, !type.conforms(to: .image) {
            throw FileProblem(message: Words.Attachment.tooLarge(name: "\(name)", size: "\(FilePrep.megabytes(size))", limit: "\(FilePrep.megabytes(25 << 20))"))
        }
        return try FilePrep.file(name: name, data: try Data(contentsOf: url), type: type)
    }
}

/// The camera, for one photo.
struct CameraPicker: UIViewControllerRepresentable {
    let took: (UIImage) -> Void
    @Environment(\.dismiss) private var dismiss

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ picker: UIImagePickerController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    @MainActor
    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: CameraPicker
        init(_ parent: CameraPicker) { self.parent = parent }

        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let image = info[.originalImage] as? UIImage { parent.took(image) }
            parent.dismiss()
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { parent.dismiss() }
    }
}

/// The files waiting for the next message, above the box: each with a remove control, going
/// up, ready, or saying why it can't go.
struct FileTray: View {
    @EnvironmentObject private var model: AppModel
    let key: String
    /// The photo opened large from the tray, before it's sent: Close and Remove, no Share.
    @State private var opened: UUID?

    var body: some View {
        let files = model.files(key)
        let notice = model.fileNotices[key]
        let photos = files.filter { $0.preview != nil }
        if !files.isEmpty || notice != nil {
            VStack(alignment: .leading, spacing: 6) {
                if !files.isEmpty {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(files) { file in
                                // One that didn't go up and kept its bytes can go again at a tap.
                                FileChip(name: file.name, mediaType: file.mediaType, thumbnail: file.thumbnail, state: file.state,
                                         retry: file.data == nil ? nil : { Task { await model.retryFile(file.id, in: key) } },
                                         open: file.preview == nil ? nil : { opened = file.id }) {
                                    model.removeFile(file.id, from: key)
                                }
                            }
                        }
                        .padding(.horizontal, 2).padding(.vertical, 2)
                    }
                }
                if let notice {
                    Text(notice).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding(.horizontal, 12).padding(.top, 8)
            .fullScreenCover(isPresented: Binding(get: { opened != nil }, set: { if !$0 { opened = nil } })) {
                let shown = photos.map { ViewedPhoto(id: $0.id.uuidString, name: $0.name, sentAt: nil, bytes: $0.preview) }
                // Remove takes the photo on screen, after any arrow (`ChatPhotos.removing`).
                PhotoViewer(photos: shown, index: photos.firstIndex { $0.id == opened } ?? 0, remove: { id in
                    // From the tray it waits in, whichever chat is shown when Remove is pressed.
                    if let photo = UUID(uuidString: id) { model.removePicked(photo) }
                })
            }
        }
    }
}

/// One file in the tray.
struct FileChip: View {
    let name: String
    let mediaType: String
    let thumbnail: Data?
    let state: PendingFile.State
    /// Tries a file that didn't go up again; nil where it can't be.
    var retry: (() -> Void)? = nil
    /// Opens a photo large before it's sent; nil for any other file.
    var open: (() -> Void)? = nil
    let remove: () -> Void

    var body: some View {
        HStack(spacing: 8) {
            if let open {
                Button(action: open) { FileIcon(mediaType: mediaType, thumbnail: thumbnail) }
                    .buttonStyle(.drivablePlain)
                    .accessibilityLabel(Words.Chat.File.`open`(name: "\(name)"))
                    .accessibilityIdentifier("tray-photo")
            } else {
                FileIcon(mediaType: mediaType, thumbnail: thumbnail)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(name).scaledFont(13, weight: .semibold).foregroundColor(Theme.ink).lineLimit(1)
                switch state {
                case .uploading:
                    HStack(spacing: 4) {
                        ProgressView().controlSize(.mini)
                        Text(Words.Chat.File.uploading).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim)
                    }
                case .ready:
                    Text(Words.Chat.File.ready).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim)
                case .failed(let why):
                    // Whole, at any text size: the reason is short words of ours or tafs cloud's, never cut.
                    Text(why).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.no)
                        .fixedSize(horizontal: false, vertical: true)
                    if let retry {
                        Button(action: retry) {
                            Text(Words.Common.tryAgain).scaledFont(12, weight: .semibold, relativeTo: .caption).foregroundColor(Theme.ink)
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("file-try-again")
                    }
                }
            }
            .frame(maxWidth: 180, alignment: .leading)
            Button(action: remove) {
                Image(systemName: "xmark")
                    .font(.system(size: 11, weight: .bold))
                    .foregroundColor(Theme.dim)
                    .frame(width: 28, height: 28)
            }
            .accessibilityLabel(Words.Chat.File.remove(name: "\(name)"))
        }
        .padding(.leading, 6).padding(.trailing, 2).padding(.vertical, 6)
        .background(Theme.panel)
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(Theme.line))
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        .accessibilityElement(children: .contain)
    }
}

/// A file's picture: a photo's thumbnail, else an icon for its kind.
struct FileIcon: View {
    let mediaType: String
    var thumbnail: Data? = nil

    var body: some View {
        Group {
            if let thumbnail, let image = UIImage(data: thumbnail) {
                Image(uiImage: image).resizable().scaledToFill()
            } else {
                symbol
            }
        }
        .frame(width: 36, height: 36)
        .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
    }

    private var symbol: some View {
        Image(systemName: Self.symbol(mediaType))
            .font(.system(size: 17, weight: .medium))
            .foregroundColor(Theme.ink)
            .frame(width: 36, height: 36)
            .background(Theme.line.opacity(0.4))
    }

    static func symbol(_ mediaType: String) -> String {
        switch mediaType {
        case _ where mediaType.hasPrefix("image/"): return "photo"
        case "application/pdf": return "doc.richtext"
        case "text/csv", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": return "tablecells"
        default: return "doc.text"
        }
    }
}

/// The files sent with a message, in the thread: its photos as pictures (`MessagePhotos`), then any other file by its
/// icon and name; each opens full size.
struct MessageFiles: View {
    @EnvironmentObject private var model: AppModel
    let files: [TafsCloud.AttachmentRef]
    /// The chat they were sent in: a taf's id, or `AppModel.setupFiles`.
    let key: String
    /// When the message was sent, under an opened photo.
    var sentAt: Date = Date()
    @State private var opening: String?
    @State private var shown: URL?

    var body: some View {
        let photos = files.filter { ChatPhotos.isPhoto($0.mediaType) }
        VStack(alignment: .trailing, spacing: 6) {
            if !photos.isEmpty {
                MessagePhotos(files: photos, key: key, sentAt: sentAt)
            }
            ForEach(files.filter { !ChatPhotos.isPhoto($0.mediaType) }) { file in
                Button {
                    guard opening == nil else { return }
                    opening = file.id
                    Task {
                        shown = await model.openFile(file, in: key)
                        opening = nil
                    }
                } label: {
                    HStack(spacing: 8) {
                        FileIcon(mediaType: file.mediaType)
                        Text(file.name).scaledFont(14, weight: .medium).foregroundColor(Theme.ink).lineLimit(1)
                        if opening == file.id { ProgressView().controlSize(.small) }
                    }
                    .padding(6).padding(.trailing, 6)
                    .background(Theme.panel)
                    .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(Theme.line))
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                }
                .buttonStyle(.drivablePlain)
                .accessibilityLabel(Words.Chat.File.`open`(name: "\(file.name)"))
            }
        }
        .quickLookPreview($shown)
    }
}
