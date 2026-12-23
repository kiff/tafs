import XCTest
import UIKit
@testable import Tafs

/// A photo in a chat is the picture itself and opens large at a tap (the photo page): what's drawn, what the viewer
/// says under it, how large it's drawn, and that a photo is read once and shared as the file itself.
@MainActor
final class PhotoTests: XCTestCase {
    override func tearDown() {
        Keychain.delete(AppModel.tokenAccount)
        try? FileManager.default.removeItem(at: AppModel.openedFiles)
        super.tearDown()
    }

    private static var tafs: URL {
        URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs")
    }

    private static func source(_ path: String) throws -> String {
        try String(contentsOf: tafs.appendingPathComponent(path), encoding: .utf8)
    }

    /// A model signed in with KIFF whose one taf is Rae, run by tafs cloud as depl_1, which takes a photo as att_1.
    private func kiffModel() async throws -> (AppModel, UUID) {
        StubProtocol.responses = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let model = AppModel(signer: StubSigner(),
                             kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
                             cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session))
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([HomeJSON.rae]))
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[{"id":"depl_1","name":"Rae","job":"refunds","kiff_agent":"rae-k3f9","status":"active"}]}"#)
        await model.useSession("kiff_dev_x")
        let rae = try XCTUnwrap(model.tafs.first { $0.name == "Rae" }?.id, "Rae is named by tafs cloud")
        StubProtocol.responses["POST /v1/tafs/depl_1/attachments"] = (200, """
        {"attachment":{"id":"att_1","kind":"image","media_type":"image/jpeg","name":"kitchen.jpg","size":5},
         "upload":{"url":"https://storage.test/put/att_1","method":"PUT","headers":{"Content-Type":"image/jpeg"}}}
        """)
        StubProtocol.responses["PUT /put/att_1"] = (200, "")
        return (model, rae)
    }

    func testAPhotoIsDrawnAsAPictureAndAnyOtherFileAsBefore() {
        XCTAssertTrue(ChatPhotos.isPhoto("image/jpeg"))
        XCTAssertTrue(ChatPhotos.isPhoto("IMAGE/PNG"), "whatever its case")
        XCTAssertFalse(ChatPhotos.isPhoto("application/pdf"), "a PDF keeps its icon and name")
        XCTAssertFalse(ChatPhotos.isPhoto("text/csv"))
        XCTAssertFalse(ChatPhotos.isPhoto("image/svg+xml"), "no image decoder draws an SVG: it keeps its icon")
        XCTAssertEqual(ChatPhotos.columns(1), 1, "one alone")
        XCTAssertEqual(ChatPhotos.columns(2), 2, "two across")
        XCTAssertEqual(ChatPhotos.columns(5), 2, "several, two across")
    }

    func testUnderAnOpenedPhotoItsTimeAndOnAnotherDayItsDate() throws {
        let now = Date()
        let earlier = now.addingTimeInterval(-60)
        if AccountTime.calendar.isDate(earlier, inSameDayAs: now) {
            XCTAssertEqual(ChatPhotos.sentWords(earlier, now: now), Words.Attachment.sentAt(time: earlier.shortTime))
        }
        let before = try XCTUnwrap(AccountTime.calendar.date(byAdding: .day, value: -3, to: now))
        let said = ChatPhotos.sentWords(before, now: now)
        XCTAssertEqual(said, Words.Attachment.sentOn(date: before.shown(date: .abbreviated, time: .omitted), time: before.shortTime),
                       "a photo from another day says its date, or it reads as today's")
        XCTAssertNotEqual(said, Words.Attachment.sentAt(time: before.shortTime))
    }

    func testZoomIsFitItsOwnSizeOrTwiceItAndNeverSmallerThanFitting() {
        let fitted = CGSize(width: 400, height: 300)
        XCTAssertEqual(ChatPhotos.Zoom.fit.scale(image: CGSize(width: 4000, height: 3000), fitted: fitted, screenScale: 2), 1)
        XCTAssertEqual(ChatPhotos.Zoom.actual.scale(image: CGSize(width: 4000, height: 3000), fitted: fitted, screenScale: 2), 5,
                       "its own pixels: 4000 at 2x is 2000 points, five times the 400 it's fitted to")
        XCTAssertEqual(ChatPhotos.Zoom.double.scale(image: CGSize(width: 4000, height: 3000), fitted: fitted, screenScale: 2), 10)
        XCTAssertEqual(ChatPhotos.Zoom.actual.scale(image: CGSize(width: 200, height: 150), fitted: fitted, screenScale: 2), 1,
                       "a small photo isn't drawn smaller than fitting")
        XCTAssertEqual(PhotoViewer.fitted(CGSize(width: 4000, height: 3000), in: CGSize(width: 800, height: 800)),
                       CGSize(width: 800, height: 600), "fitted with its proportions kept")
        XCTAssertEqual(ChatPhotos.Zoom.allCases.map(\.words).count, 3, "Fit, Actual size and 200%")
        XCTAssertEqual(ChatPhotos.pinched(0.4), 1, "a pinch never draws it smaller than fitting")
        XCTAssertEqual(ChatPhotos.pinched(3), 3, "a pinch keeps the size it reached")
        XCTAssertEqual(ChatPhotos.pinched(40), ChatPhotos.mostScale)
    }

    /// Two photos in the tray, the first opened, the arrow to the second, Remove: the second goes, the first stays.
    func testRemoveTakesThePhotoOnScreenNotTheOneOpenedFirst() throws {
        let photos = [ViewedPhoto(id: "first", name: "a.jpg", sentAt: nil, bytes: Data([1])),
                      ViewedPhoto(id: "second", name: "b.jpg", sentAt: nil, bytes: Data([2]))]
        var index = 0
        index += 1
        XCTAssertEqual(ChatPhotos.removing(photos, shown: index), "second")
        XCTAssertEqual(ChatPhotos.removing(photos, shown: 0), "first")
        XCTAssertNil(ChatPhotos.removing(photos, shown: 2))
        let viewer = try Self.source("Views/PhotoViews.swift")
        XCTAssertTrue(viewer.contains("if let id = ChatPhotos.removing(photos, shown: index) { remove(id) }"), "Remove reads the shown index")
        let tray = try Self.source("Views/AttachViews.swift")
        XCTAssertTrue(tray.contains("remove: { id in"), "the tray removes the id it's given, not the one it opened")
        XCTAssertTrue(tray.contains("if let photo = UUID(uuidString: id) { model.removePicked(photo) }"), "from the tray that holds it")
    }

    /// Remove finds the tray the photo waits in, whatever chat is shown when it's pressed.
    func testRemoveTakesATrayPhotoFromTheTrayItWaitsIn() async throws {
        let (model, rae) = try await kiffModel()
        let key = rae.uuidString
        await model.attach(PreparedFile(name: "kitchen.jpg", mediaType: "image/jpeg", data: Data([0xFF, 0xD8, 0xFF, 0xD9]), thumbnail: nil), to: key)
        let picked = try XCTUnwrap(model.files(key).first?.id)
        model.removePicked(picked)
        XCTAssertTrue(model.files(key).isEmpty, "taken from the tray it was picked in, by its id alone")
    }

    /// Zoomed in, the picture scrolls to each of its edges; fitted, it doesn't need to.
    func testZoomedInThePictureScrollsToEachEdge() throws {
        let viewer = try Self.source("Views/PhotoViews.swift")
        XCTAssertTrue(viewer.contains("if now > 1 {\n            ScrollView([.horizontal, .vertical], showsIndicators: false) {"))
        XCTAssertTrue(viewer.contains(".updating($pinching) { value, pinch, _ in pinch = value }"), "the pinch hangs on what holds both, and ends")
        XCTAssertFalse(viewer.contains(".gesture(pinch)") || viewer.contains("simultaneousGesture(pinch)"), "never on one branch")
        XCTAssertFalse(viewer.contains(".scaleEffect("), "never a scale effect, whose corners can't be reached")
        XCTAssertTrue(viewer.contains(".task(id: photo) {"), "a photo opened before its copy came is decoded once it does")
    }

    /// Zoom's button says the choice it's at, and otherwise the percent of the photo's own pixels, as the choices count.
    func testZoomsButtonSaysTheChoiceAndCountsFromThePhotosOwnPixels() {
        let photo = CGSize(width: 3000, height: 2000)
        let fitted = CGSize(width: 390, height: 260)
        for zoom in ChatPhotos.Zoom.allCases {
            let at = zoom.scale(image: photo, fitted: fitted, screenScale: 3)
            XCTAssertEqual(ChatPhotos.zoomWords(at, image: photo, fitted: fitted, screenScale: 3), zoom.words, "\(zoom)")
        }
        XCTAssertEqual(ChatPhotos.zoomWords(1.5, image: photo, fitted: fitted, screenScale: 3),
                       (1.5 * 390 * 3 / 3000).formatted(.percent.precision(.fractionLength(0))), "a pinch between: of its own pixels")
    }

    func testAPhotoPickedOpensFromTheTrayAndAnotherFileDoesnt() async throws {
        let (model, rae) = try await kiffModel()
        let key = rae.uuidString
        let bytes = Data([0xFF, 0xD8, 0xFF, 0xD9])
        await model.attach(PreparedFile(name: "kitchen.jpg", mediaType: "image/jpeg", data: bytes, thumbnail: nil), to: key)
        let photo = try XCTUnwrap(model.files(key).first)
        XCTAssertEqual(photo.preview, bytes, "a photo keeps its picture while it waits, so a tap opens it large")
        model.removeFile(photo.id, from: key)

        StubProtocol.responses["POST /v1/tafs/depl_1/attachments"] = (200, """
        {"attachment":{"id":"att_2","kind":"text","media_type":"text/plain","name":"policy.txt","size":5},
         "upload":{"url":"https://storage.test/put/att_1","method":"PUT","headers":{"Content-Type":"text/plain"}}}
        """)
        await model.attach(PreparedFile(name: "policy.txt", mediaType: "text/plain", data: Data("hello".utf8), thumbnail: nil), to: key)
        XCTAssertNil(model.files(key).first?.preview, "a file that isn't a photo opens as before, once it's sent")
    }

    /// A photo is decoded at the size it's drawn: a tile holds a small picture, and Actual size still knows its own.
    func testAPhotoIsDecodedAtTheSizeItsDrawn() async throws {
        let wide = UIGraphicsImageRenderer(size: CGSize(width: 3000, height: 1500), format: {
            let f = UIGraphicsImageRendererFormat(); f.scale = 1; return f
        }()).image { context in
            UIColor.orange.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 3000, height: 1500))
        }
        let bytes = try XCTUnwrap(wide.jpegData(compressionQuality: 0.8))
        let photo = ViewedPhoto(id: "p", name: "wide.jpg", sentAt: nil, bytes: bytes)
        let read = await DecodedPhoto.read(photo, longest: DecodedPhoto.tile)
        let tile = try XCTUnwrap(read)
        XCTAssertEqual(tile.pixels, CGSize(width: 3000, height: 1500), "its own size, for Actual size")
        XCTAssertLessThanOrEqual(max(tile.image.size.width * tile.image.scale, tile.image.size.height * tile.image.scale),
                                 CGFloat(DecodedPhoto.tile), "a tile never holds the whole picture")
        let none = await DecodedPhoto.read(ViewedPhoto(id: "x", name: "x", sentAt: nil, bytes: Data("not a photo".utf8)), longest: 64)
        XCTAssertNil(none, "what doesn't decode draws nothing")
    }

    /// A photo the thread drew is read once: opening it, sharing it and saving it use the copy already on this device.
    func testAPhotoTheThreadReadIsntFetchedAgain() async throws {
        let (model, rae) = try await kiffModel()
        let ref = TafsCloud.AttachmentRef(id: "att_9", kind: "image", mediaType: "image/jpeg", name: "kitchen.jpg", size: 4)
        let kept = AppModel.keptCopy(ref)
        try FileManager.default.createDirectory(at: kept.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data([0xFF, 0xD8, 0xFF, 0xD9]).write(to: kept)
        StubProtocol.sent = []
        let opened = await model.openFile(ref, in: rae.uuidString)
        XCTAssertEqual(opened, kept)
        XCTAssertFalse(StubProtocol.sent.contains { $0.url?.path.hasSuffix("/attachments/att_9") == true }, "nothing asked of tafs cloud again")
        XCTAssertTrue(kept.path.hasPrefix(AppModel.openedFiles.path), "the copy is where sign-out removes it")
    }

    /// A chat opened with no network says nothing for the photos it draws; a tap on one says why.
    func testAPhotoTheThreadCantReadSaysNothingUntilItsTapped() async throws {
        let (model, rae) = try await kiffModel()
        let key = rae.uuidString
        let ref = TafsCloud.AttachmentRef(id: "att_8", kind: "image", mediaType: "image/jpeg", name: "away.jpg", size: 4)
        StubProtocol.responses["GET /v1/tafs/depl_1/attachments/att_8"] = (503, #"{"error":"unavailable"}"#)
        let drawn = await model.openFile(ref, in: key, quietly: true)
        XCTAssertNil(drawn)
        XCTAssertNil(model.fileNotices[key], "drawn quietly: nothing said")
        let tapped = await model.openFile(ref, in: key)
        XCTAssertNil(tapped)
        XCTAssertNotNil(model.fileNotices[key], "a tap says why")
        let tiles = try Self.source("Views/PhotoViews.swift")
        XCTAssertTrue(tiles.contains("await model.openFile(file, in: key, quietly: true)"), "the thread reads quietly")
        XCTAssertTrue(tiles.contains("} else if unread || undecoded {"), "one that can't be read shows its icon, never a spinner for good")
    }

    /// A photo still coming when the person signs out is never written: the next session finds nothing of it.
    func testAPhotoStillComingAtSignOutIsNeverWritten() async throws {
        let (model, rae) = try await kiffModel()
        let ref = TafsCloud.AttachmentRef(id: "att_7", kind: "image", mediaType: "image/jpeg", name: "late.jpg", size: 4)
        StubProtocol.responses["GET /v1/tafs/depl_1/attachments/att_7"] = (200, #"{"url":"https://storage.test/get/att_7"}"#)
        StubProtocol.responses["GET /get/att_7"] = (200, "jpeg")
        StubProtocol.holdOnce = "GET /get/att_7"
        let reading = Task { await model.openFile(ref, in: rae.uuidString) }
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
            DispatchQueue.global().async { StubProtocol.arrived.wait(); done.resume() }
        }
        await model.signOut()
        StubProtocol.release.signal()
        let opened = await reading.value
        XCTAssertNil(opened, "nothing opens for the session before")
        XCTAssertFalse(FileManager.default.fileExists(atPath: AppModel.keptCopy(ref).path), "and nothing is written")
        XCTAssertNil(model.fileNotices[rae.uuidString], "nor said")
    }

    /// What the owner looked at, held in the code: the viewer's four buttons, each named; Share hands over the file itself;
    /// Escape and Close close it; the tray's viewer has Remove, and neither Share nor Save.
    func testTheOpenedPhotoHasItsButtonsAndSharesTheFileItself() throws {
        let photos = try Self.source("Views/PhotoViews.swift")
        for id in ["photo-zoom", "photo-save", "photo-share", "photo-close", "photo-remove", "photo-previous", "photo-next"] {
            XCTAssertTrue(photos.contains("accessibilityIdentifier(\"\(id)\")"), "\(id) is drawn")
        }
        XCTAssertTrue(photos.contains(".keyboardShortcut(.cancelAction)"), "Escape closes it, as Close does")
        XCTAssertTrue(photos.contains(".onTapGesture { dismiss() }"), "a tap outside closes it")
        XCTAssertTrue(photos.contains("ChatPhotos.swipeDownToClose { dismiss() }"), "a swipe down closes it")
        XCTAssertTrue(photos.contains("ShareLink(item: file)"), "Share hands over the file on this device")
        XCTAssertFalse(photos.contains("ShareLink(item: URL(string"), "never a link to it (sr-files)")
        let tray = try XCTUnwrap(photos.components(separatedBy: "if let remove {").last?.components(separatedBy: "} else if let file").first)
        XCTAssertFalse(tray.contains("PhotoActions") || tray.contains("ShareLink"), "a photo not sent yet has no Share or Save")
        for button in ["Words.Attachment.zoom", "Words.Files.share", "Words.Common.close", "Words.Attachment.saveToPhotos",
                       "Words.Files.download", "Words.Attachment.previousPhoto", "Words.Attachment.nextPhoto"] {
            XCTAssertTrue(photos.contains(button), "\(button) names a button")
        }
    }

    /// Both chats draw a message's photos through the same view: Coach's and a taf's.
    func testBothChatsDrawPhotosAsPictures() throws {
        let attach = try Self.source("Views/AttachViews.swift")
        XCTAssertTrue(attach.contains("MessagePhotos(files: photos, key: key, sentAt: sentAt)"))
        XCTAssertTrue(attach.contains("ForEach(files.filter { !ChatPhotos.isPhoto($0.mediaType) })"), "other files as before")
        let chat = try Self.source("Views/TafChatView.swift")
        XCTAssertTrue(chat.contains("MessageFiles(files: message.attachments, key: taf?.id.uuidString ?? AppModel.setupFiles, sentAt: message.at)"))
    }
}
