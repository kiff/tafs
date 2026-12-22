import ImageIO
import Photos
import SwiftUI
import UIKit
import UniformTypeIdentifiers

// A photo in a chat is the picture itself, and opens large at a tap (the photo page): one
// alone at a modest width, several two across, in Coach's chat and in a taf's. Opened, it's over the app with Zoom,
// Save to Photos (Download on a Mac), Share and Close always at the top right, and its name and when it was sent under
// it. Share hands the file itself to the system, never a link (`sr-files`). A file that isn't a photo stays as it was.

/// What the thread and the viewer decide about photos, apart from drawing them, so the tests can read it.
enum ChatPhotos {
    /// A file drawn as a picture: what tafs cloud calls an image.
    static func isPhoto(_ mediaType: String) -> Bool { mediaType.lowercased().hasPrefix("image/") }

    /// The widest one photo alone is drawn, in points; several share the bubble's width, two across.
    static let aloneWidth: CGFloat = 220
    /// Two across for two photos or more; one alone.
    static func columns(_ count: Int) -> Int { count >= 2 ? 2 : 1 }

    /// "sent at 20:58" today, in the account's zone and the device's clock; with its date on another day, so an old photo
    /// doesn't read as today's.
    static func sentWords(_ at: Date, now: Date = Date()) -> String {
        if AccountTime.calendar.isDate(at, inSameDayAs: now) { return Words.Attachment.sentAt(time: at.shortTime) }
        return Words.Attachment.sentOn(date: at.shown(date: .abbreviated, time: .omitted), time: at.shortTime)
    }

    /// How large an opened photo is drawn: to fit the screen, at its own size, or twice that.
    enum Zoom: CaseIterable, Equatable {
        case fit, actual, double

        var words: String {
            switch self {
            case .fit: return Words.Attachment.zoomFit
            case .actual: return Words.Attachment.zoomActual
            case .double: return (2.0).formatted(.percent)
            }
        }

        /// The scale over the fitted picture: its own pixels at `actual`, twice them at `double`, never below fitting.
        func scale(image: CGSize, fitted: CGSize, screenScale: CGFloat) -> CGFloat {
            guard self != .fit, fitted.width > 0 else { return 1 }
            let actual = image.width / screenScale / fitted.width
            return max(1, self == .actual ? actual : actual * 2)
        }
    }

    /// Where Escape, a tap outside, a swipe down and Close all lead: the viewer closes, the chat stays as it was.
    static let swipeDownToClose: CGFloat = 120
}

/// One photo the viewer can show: one sent in the thread, read from its kept copy, or one waiting in the tray.
struct ViewedPhoto: Identifiable, Equatable {
    let id: String
    let name: String
    /// When it was sent; nil in the tray.
    let sentAt: Date?
    /// Its copy on this device: what Share and Save hand over. Nil until it's read.
    var file: URL?
    /// The tray's own bytes, before it's sent.
    var bytes: Data?

}

/// A photo decoded at the size it's drawn, off the main thread: a tile never holds the whole picture, and a large one
/// never stalls the chat. Its own size in pixels comes with it, for Actual size.
struct DecodedPhoto: @unchecked Sendable {
    // Made once and never changed: safe to hand back from the decoding task.
    let image: UIImage
    let pixels: CGSize

    /// The longest side a tile is decoded at, in pixels.
    static let tile = 640
    /// The longest side an opened photo is decoded at: room for 200% on a large screen.
    static let opened = 4096

    static func read(_ photo: ViewedPhoto, longest: Int) async -> DecodedPhoto? {
        let file = photo.file, bytes = photo.bytes
        return await Task.detached(priority: .userInitiated) { () -> DecodedPhoto? in
            let options = [kCGImageSourceShouldCache: false] as CFDictionary
            let source: CGImageSource?
            if let bytes { source = CGImageSourceCreateWithData(bytes as CFData, options) }
            else if let file { source = CGImageSourceCreateWithURL(file as CFURL, options) }
            else { source = nil }
            guard let source, CGImageSourceGetCount(source) > 0,
                  let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, options) as? [CFString: Any],
                  let width = properties[kCGImagePropertyPixelWidth] as? Int,
                  let height = properties[kCGImagePropertyPixelHeight] as? Int else { return nil }
            let thumb = [kCGImageSourceCreateThumbnailFromImageAlways: true,
                         kCGImageSourceCreateThumbnailWithTransform: true,
                         kCGImageSourceShouldCacheImmediately: true,
                         kCGImageSourceThumbnailMaxPixelSize: longest] as CFDictionary
            guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, thumb) else { return nil }
            return DecodedPhoto(image: UIImage(cgImage: image), pixels: CGSize(width: width, height: height))
        }.value
    }
}

/// The photos sent with one message: the pictures, one alone or two across, each with its name under it.
struct MessagePhotos: View {
    @EnvironmentObject private var model: AppModel
    let files: [TafsCloud.AttachmentRef]
    let key: String
    let sentAt: Date
    @State private var copies: [String: URL] = [:]
    @State private var opened: Int?

    var body: some View {
        let columns = Array(repeating: GridItem(.flexible(), spacing: 8), count: ChatPhotos.columns(files.count))
        LazyVGrid(columns: columns, spacing: 8) {
            ForEach(Array(files.enumerated()), id: \.element.id) { index, file in
                PhotoTile(name: file.name, file: copies[file.id], open: { opened = index })
                    .task(id: file.id) {
                        if copies[file.id] == nil, let url = await model.openFile(file, in: key) { copies[file.id] = url }
                    }
            }
        }
        .frame(maxWidth: files.count == 1 ? ChatPhotos.aloneWidth : nil)
        .fullScreenCover(isPresented: Binding(get: { opened != nil }, set: { if !$0 { opened = nil } })) {
            PhotoViewer(photos: files.map { ViewedPhoto(id: $0.id, name: $0.name, sentAt: sentAt, file: copies[$0.id]) },
                        index: opened ?? 0)
        }
    }
}

/// One photo in the thread: the picture, rounded, its name under it. A tap opens it; a long press gives Share, Save to
/// Photos and Open without opening it, and on a Mac the pointer over it shows Share and Download.
struct PhotoTile: View {
    let name: String
    let file: URL?
    let open: () -> Void
    @State private var hovering = false
    @State private var shown: DecodedPhoto?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Button(action: open) {
                ZStack {
                    Theme.line.opacity(0.4)
                    if let shown {
                        Image(uiImage: shown.image).resizable().scaledToFill()
                    } else {
                        ProgressView().controlSize(.small)
                    }
                }
                .aspectRatio(4 / 3, contentMode: .fit)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay(alignment: .topTrailing) {
                    #if targetEnvironment(macCatalyst)
                    if hovering, let file { PhotoActions(file: file, compact: true).padding(6) }
                    #endif
                }
            }
            .buttonStyle(.drivablePlain)
            .accessibilityLabel(Words.Chat.File.`open`(name: "\(name)"))
            .accessibilityIdentifier("chat-photo")
            .onHover { hovering = $0 }
            .contextMenu {
                if let file {
                    ShareLink(item: file) { Label(Words.Files.share, systemImage: "square.and.arrow.up") }
                    #if !targetEnvironment(macCatalyst)
                    // On a Mac, Download asks where it goes, from the pointer's buttons or the opened photo: a menu has
                    // closed by then.
                    Button { Task { _ = await PhotoSaving.toPhotos(file) } } label: {
                        Label(Words.Attachment.saveToPhotos, systemImage: "square.and.arrow.down")
                    }
                    #endif
                }
                Button(action: open) { Label(Words.Common.open, systemImage: "arrow.up.left.and.arrow.down.right") }
            }
            Text(name).scaledFont(11, relativeTo: .caption2).foregroundColor(Theme.dim).lineLimit(1)
        }
        .task(id: file) {
            guard let file else { return }
            shown = await DecodedPhoto.read(ViewedPhoto(id: file.path, name: name, sentAt: nil, file: file), longest: DecodedPhoto.tile)
        }
    }
}

/// Share and Save, side by side, each named: on a photo under the pointer, and in the opened photo's bar.
struct PhotoActions: View {
    let file: URL
    var compact = false

    var body: some View {
        HStack(spacing: compact ? 4 : 8) {
            PhotoSaveButton(file: file, compact: compact)
            ShareLink(item: file) {
                PhotoBarIcon(symbol: "square.and.arrow.up", compact: compact)
            }
            .accessibilityLabel(Words.Files.share)
            .help(Words.Files.share)
            .accessibilityIdentifier("photo-share")
        }
    }
}

/// Save to Photos on iPhone and iPad, with the system's own ask the first time; Download on a Mac, where the person says
/// where it goes.
struct PhotoSaveButton: View {
    let file: URL
    var compact = false
    @State private var saved = false
    @State private var exporting = false

    private var words: String {
        #if targetEnvironment(macCatalyst)
        Words.Files.download
        #else
        Words.Attachment.saveToPhotos
        #endif
    }

    var body: some View {
        Button(action: save) {
            PhotoBarIcon(symbol: saved ? "checkmark" : "square.and.arrow.down", compact: compact)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(words)
        .help(words)
        .accessibilityIdentifier("photo-save")
        .fileExporter(isPresented: $exporting, document: PhotoDocument(file: file),
                      contentType: UTType(filenameExtension: file.pathExtension) ?? .image,
                      defaultFilename: file.lastPathComponent) { _ in }
    }

    private func save() {
        #if targetEnvironment(macCatalyst)
        exporting = true
        #else
        Task { if await PhotoSaving.toPhotos(file) { saved = true } }
        #endif
    }
}

/// Save to Photos: the system asks its add-only permission the first time (the app can't see the library), then the
/// photo's own file is added as it is.
enum PhotoSaving {
    /// Whether it was added; refused or failed, nothing is.
    static func toPhotos(_ file: URL) async -> Bool {
        let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        guard status == .authorized || status == .limited else { return false }
        do {
            try await PHPhotoLibrary.shared().performChanges {
                PHAssetCreationRequest.forAsset().addResource(with: .photo, fileURL: file, options: nil)
            }
            return true
        } catch {
            return false
        }
    }
}

/// The file itself, for Download on a Mac.
struct PhotoDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.image] }
    let file: URL
    init(file: URL) { self.file = file }
    init(configuration: ReadConfiguration) throws { throw CocoaError(.featureUnsupported) }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper { try FileWrapper(url: file) }
}

/// One of the opened photo's buttons: a dark rounded square with its symbol.
struct PhotoBarIcon: View {
    let symbol: String
    var compact = false

    var body: some View {
        Image(systemName: symbol)
            .font(.system(size: compact ? 12 : 15, weight: .semibold))
            .foregroundColor(.white)
            .frame(width: compact ? 26 : 36, height: compact ? 26 : 36)
            .background(Color.black.opacity(0.62))
            .clipShape(RoundedRectangle(cornerRadius: compact ? 8 : 10, style: .continuous))
    }
}

/// A photo opened large, over the app: Zoom, Save, Share and Close always at the top right, its name and when it was
/// sent under it, arrows to the conversation's other photos. A tap outside, a swipe down, Escape and Close close it.
/// In the tray it has Close and Remove, and no Share or Save: it isn't sent yet.
struct PhotoViewer: View {
    let photos: [ViewedPhoto]
    @State var index: Int
    /// The tray's Remove; nil in the thread.
    var remove: (() -> Void)? = nil
    @Environment(\.dismiss) private var dismiss
    @Environment(\.displayScale) private var screenScale
    @State private var zoom: ChatPhotos.Zoom = .fit
    @State private var pinch: CGFloat = 1
    @State private var drag: CGFloat = 0
    @State private var decoded: [String: DecodedPhoto] = [:]

    private var photo: ViewedPhoto? { photos.indices.contains(index) ? photos[index] : nil }

    var body: some View {
        ZStack {
            // Outside the photo, the chat blurred and dimmed behind it: a tap there closes it.
            ZStack {
                Rectangle().fill(.ultraThinMaterial)
                Color.black.opacity(0.55)
            }
                .ignoresSafeArea()
                .contentShape(Rectangle())
                .onTapGesture { dismiss() }
                .accessibilityHidden(true)
            VStack(spacing: 12) {
                Spacer(minLength: 56)
                if let photo, let shown = decoded[photo.id] {
                    GeometryReader { space in
                        let fitted = Self.fitted(shown.pixels, in: space.size)
                        Image(uiImage: shown.image).resizable().scaledToFit()
                            .frame(width: fitted.width, height: fitted.height)
                            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                            .scaleEffect(zoom.scale(image: shown.pixels, fitted: fitted, screenScale: screenScale) * pinch)
                            .offset(y: drag)
                            .frame(width: space.size.width, height: space.size.height)
                            .gesture(MagnificationGesture().onChanged { pinch = max(1, $0) }.onEnded { _ in pinch = 1 })
                            .simultaneousGesture(DragGesture(minimumDistance: 12).onChanged { value in
                                if zoom == .fit, abs(value.translation.height) > abs(value.translation.width) {
                                    drag = max(0, value.translation.height)
                                }
                            }.onEnded { value in
                                if zoom == .fit, value.translation.height > ChatPhotos.swipeDownToClose { dismiss() }
                                else if zoom == .fit, abs(value.translation.width) > 80 { step(value.translation.width < 0 ? 1 : -1) }
                                drag = 0
                            })
                            .accessibilityLabel(photo.name)
                            .accessibilityIdentifier("photo-opened")
                    }
                } else {
                    ProgressView().tint(.white).frame(maxHeight: .infinity)
                }
                if let photo {
                    Text([photo.name, photo.sentAt.map { ChatPhotos.sentWords($0) }].compactMap { $0 }.joined(separator: " · "))
                        .scaledFont(13, relativeTo: .footnote).foregroundColor(.white.opacity(0.9))
                        .lineLimit(1).padding(.horizontal, 24)
                }
                Spacer(minLength: 24)
            }
            if photos.count > 1 { arrows }
        }
        .overlay(alignment: .topTrailing) { bar.padding(14) }
        .modifier(SeeThrough())
        .onChange(of: index) { _ in zoom = .fit }
        .task(id: index) {
            guard let photo, decoded[photo.id] == nil else { return }
            decoded[photo.id] = await DecodedPhoto.read(photo, longest: DecodedPhoto.opened)
        }
    }

    private var bar: some View {
        HStack(spacing: 8) {
            if photo?.file != nil || photo?.bytes != nil {
                Menu {
                    ForEach(ChatPhotos.Zoom.allCases, id: \.self) { z in
                        Button { zoom = z } label: {
                            if z == zoom { Label(z.words, systemImage: "checkmark") } else { Text(z.words) }
                        }
                    }
                } label: {
                    HStack(spacing: 4) {
                        Text(zoom.words).scaledFont(13, weight: .semibold)
                        Image(systemName: "chevron.down").font(.system(size: 10, weight: .bold))
                    }
                    .foregroundColor(.white).padding(.horizontal, 10).frame(height: 36)
                    .background(Color.black.opacity(0.62))
                    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                }
                .accessibilityLabel(Words.Attachment.zoom)
                .help(Words.Attachment.zoom)
                .accessibilityIdentifier("photo-zoom")
            }
            if let remove {
                Button {
                    remove()
                    dismiss()
                } label: { PhotoBarIcon(symbol: "trash") }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Words.Chat.File.remove(name: "\(photo?.name ?? "")"))
                    .help(Words.Chat.File.remove(name: "\(photo?.name ?? "")"))
                    .accessibilityIdentifier("photo-remove")
            } else if let file = photo?.file {
                PhotoActions(file: file)
            }
            Button { dismiss() } label: { PhotoBarIcon(symbol: "xmark") }
                .buttonStyle(.plain)
                .keyboardShortcut(.cancelAction)
                .accessibilityLabel(Words.Common.close)
                .help(Words.Common.close)
                .accessibilityIdentifier("photo-close")
        }
    }

    private var arrows: some View {
        HStack {
            Button { step(-1) } label: { PhotoBarIcon(symbol: "chevron.backward").clipShape(Circle()) }
                .buttonStyle(.plain).disabled(index == 0)
                .keyboardShortcut(.leftArrow, modifiers: [])
                .accessibilityLabel(Words.Attachment.previousPhoto)
                .accessibilityIdentifier("photo-previous")
            Spacer()
            Button { step(1) } label: { PhotoBarIcon(symbol: "chevron.forward").clipShape(Circle()) }
                .buttonStyle(.plain).disabled(index == photos.count - 1)
                .keyboardShortcut(.rightArrow, modifiers: [])
                .accessibilityLabel(Words.Attachment.nextPhoto)
                .accessibilityIdentifier("photo-next")
        }
        .padding(.horizontal, 14)
    }

    private func step(_ by: Int) {
        let next = index + by
        if photos.indices.contains(next) { index = next }
    }

    /// The largest size an image fits in, its proportions kept.
    static func fitted(_ image: CGSize, in space: CGSize) -> CGSize {
        guard image.width > 0, image.height > 0, space.width > 0, space.height > 0 else { return .zero }
        let scale = min(space.width / image.width, space.height / image.height)
        return CGSize(width: image.width * scale, height: image.height * scale)
    }
}

/// A full-screen cover with nothing of its own behind it, so the chat shows through, blurred and dimmed; before iOS
/// 16.4, the system's own background, dimmed.
private struct SeeThrough: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 16.4, macCatalyst 16.4, *) {
            content.presentationBackground(.clear)
        } else {
            content
        }
    }
}
