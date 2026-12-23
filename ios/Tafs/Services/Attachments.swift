import CryptoKit
import Foundation
import UniformTypeIdentifiers
import UIKit

/// A file the person picked for their next message (kiff/tafs#209), while it goes up. It is
/// sent with the message once it's `ready`; a file that failed says why.
struct PendingFile: Identifiable, Equatable {
    enum State: Equatable {
        case uploading
        case ready(TafsCloud.AttachmentRef)
        case failed(String)
    }
    let id: UUID
    let name: String
    let mediaType: String
    /// A small JPEG for the tray: a photo's, else nil.
    let thumbnail: Data?
    var state: State
    /// Its bytes, kept until it's up, sent or taken away, so one that didn't go up can go again: by a tap, or by itself
    /// once the network is back. Nothing of it stays after a sign-out, which empties the trays.
    var data: Data? = nil
    /// It failed for want of a network, so it goes up again by itself once the network is back.
    var waitsForNetwork = false
    /// A photo's own bytes, kept while it waits in the tray, so a tap opens it large before it's sent. Nil for any other
    /// file; gone with the tray.
    var preview: Data? = nil

    var ref: TafsCloud.AttachmentRef? {
        if case .ready(let ref) = state { return ref }
        return nil
    }
}

/// A file made ready to attach: its bytes as tafs sends them, its media type and its name.
struct PreparedFile: Equatable {
    let name: String
    let mediaType: String
    let data: Data
    let thumbnail: Data?
}

/// A file that can't be attached, in words the person reads.
struct FileProblem: LocalizedError, Equatable {
    let message: String
    var errorDescription: String? { message }
}

/// What a person may attach, and making it ready (kiff/tafs#209): the same types and limits
/// kiff/agents keeps, checked here first so a file over its limit is refused before upload.
enum FilePrep {
    static let perMessage = 5
    /// A photo's long edge, at most: the most the model reads.
    static let longEdge: CGFloat = 2576

    private static let mb = 1 << 20
    /// The media types tafs takes, with the most each may weigh.
    static let limits: [String: Int] = [
        "image/jpeg": 10 * mb, "image/png": 10 * mb, "image/gif": 10 * mb, "image/webp": 10 * mb,
        "application/pdf": 25 * mb,
        "text/plain": 2 * mb, "text/csv": 2 * mb, "text/markdown": 2 * mb,
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document": 2 * mb,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": 2 * mb,
    ]

    /// The kinds of file the Files picker offers.
    static var pickable: [UTType] {
        var types: [UTType] = [.pdf, .plainText, .commaSeparatedText, .image]
        for id in ["net.daringfireball.markdown", "org.openxmlformats.wordprocessingml.document", "org.openxmlformats.spreadsheetml.sheet"] {
            if let t = UTType(id) { types.append(t) }
        }
        return types
    }

    /// The media type tafs sends a file of `type` as; nil when it can't be attached.
    static func mediaType(_ type: UTType) -> String? {
        if type.conforms(to: .pdf) { return "application/pdf" }
        if type.conforms(to: .commaSeparatedText) { return "text/csv" }
        if let md = UTType("net.daringfireball.markdown"), type.conforms(to: md) { return "text/markdown" }
        if type.conforms(to: .plainText) { return "text/plain" }
        if let word = UTType("org.openxmlformats.wordprocessingml.document"), type.conforms(to: word) {
            return "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        }
        if let excel = UTType("org.openxmlformats.spreadsheetml.sheet"), type.conforms(to: excel) {
            return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        }
        if type.conforms(to: .jpeg) { return "image/jpeg" }
        if type.conforms(to: .png) { return "image/png" }
        if type.conforms(to: .gif) { return "image/gif" }
        if type.conforms(to: .webP) { return "image/webp" }
        return nil
    }

    /// A file from Files, as it is: refused when it can't be attached or is over its limit.
    /// Every image is made a JPEG as a photo is, so it carries no more than one does: no
    /// location or other metadata, whatever its format.
    static func file(name: String, data: Data, type: UTType) throws -> PreparedFile {
        if type.conforms(to: .image) {
            return try photo(data, name: name)
        }
        guard let mt = mediaType(type) else {
            throw FileProblem(message: Words.Attachment.wrongKind(name: "\(name)"))
        }
        try check(name: name, size: data.count, mediaType: mt)
        return PreparedFile(name: name, mediaType: mt, data: data, thumbnail: nil)
    }

    /// Refuses a file over its type's limit, saying which.
    static func check(name: String, size: Int, mediaType: String) throws {
        guard let limit = limits[mediaType] else {
            throw FileProblem(message: Words.Attachment.cantAttach(name: "\(name)"))
        }
        if size > limit {
            throw FileProblem(message: Words.Attachment.tooLarge(name: "\(name)", size: "\(megabytes(size))", limit: "\(megabytes(limit))"))
        }
    }

    static func megabytes(_ n: Int) -> String {
        String(format: "%.1f MB", Double(n) / Double(1 << 20))
    }

    /// A file's SHA-256, in lowercase hex, as its upload is signed for.
    static func sha256(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    /// A photo, any format the phone reads (HEIC included): as a JPEG, its long edge at most
    /// 2576 px, with a small thumbnail for the tray.
    static func photo(_ data: Data, name: String) throws -> PreparedFile {
        guard let image = UIImage(data: data) else {
            throw FileProblem(message: Words.Chat.Attach.notAPhoto(name: "\(name)"))
        }
        return try photo(image, name: name)
    }

    static func photo(_ image: UIImage, name: String) throws -> PreparedFile {
        let jpeg = scaled(image, to: longEdge).jpegData(compressionQuality: 0.85)
        guard let jpeg else { throw FileProblem(message: Words.Chat.Attach.notAPhoto(name: "\(name)")) }
        let base = (name as NSString).deletingPathExtension
        let named = (base.isEmpty ? Words.Attachment.photo : base) + ".jpg"
        try check(name: named, size: jpeg.count, mediaType: "image/jpeg")
        return PreparedFile(name: named, mediaType: "image/jpeg", data: jpeg,
                            thumbnail: scaled(image, to: 160).jpegData(compressionQuality: 0.7))
    }

    /// The image redrawn with its long edge at most `edge` points' worth of pixels, on white:
    /// always drawn again, so only its pixels are kept, and a transparent PNG isn't black as a JPEG.
    static func scaled(_ image: UIImage, to edge: CGFloat) -> UIImage {
        let size = CGSize(width: image.size.width * image.scale, height: image.size.height * image.scale)
        let long = max(size.width, size.height)
        guard long > 0 else { return image }
        let ratio = min(1, edge / long)
        let target = CGSize(width: max(1, (size.width * ratio).rounded()), height: max(1, (size.height * ratio).rounded()))
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        format.opaque = true
        return UIGraphicsImageRenderer(size: target, format: format).image { ctx in
            UIColor.white.setFill()
            ctx.fill(CGRect(origin: .zero, size: target))
            image.draw(in: CGRect(origin: .zero, size: target))
        }
    }
}
