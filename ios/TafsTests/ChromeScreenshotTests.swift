import CryptoKit
import XCTest
@testable import Tafs

/// The picture kept before a Chrome step's act (docs/chrome.md, "Screenshots of a run's acts"): what the app accepts of
/// planque's answer, and nothing else.
final class ChromeScreenshotTests: XCTestCase {
    private func webp(_ size: Int = 64) -> Data {
        var d = Data("RIFF".utf8)
        d.append(contentsOf: [UInt8(truncatingIfNeeded: size), 0, 0, 0])
        d.append(Data("WEBP".utf8))
        d.append(Data(repeating: 7, count: size - 4))
        return d
    }

    private func answer(_ image: Data, sha: String? = nil, at: String = "2026-11-22T17:20:00Z", image text: String? = nil) -> Data {
        let hash = sha ?? SHA256.hash(data: image).map { String(format: "%02x", $0) }.joined()
        let body: [String: String] = ["step": "st_1", "run": "r1", "grant": "g1", "taken_at": at, "sha256": hash,
                                      "image": text ?? ChromePairing.base64URL(image)]
        return try! JSONSerialization.data(withJSONObject: body)
    }

    func testAPictureWhoseHashHoldsIsRead() throws {
        let image = webp()
        let shot = try XCTUnwrap(PlanqueClient.ChromeScreenshot.read(answer(image), step: "st_1"))
        XCTAssertEqual(shot.step, "st_1")
        XCTAssertEqual(shot.image, image)
        XCTAssertEqual(shot.takenAt, ISO8601DateFormatter().date(from: "2026-11-22T17:20:00Z"))
    }

    func testAnythingElseIsNotShown() {
        let image = webp()
        XCTAssertNil(PlanqueClient.ChromeScreenshot.read(answer(image, sha: String(repeating: "0", count: 64)), step: "st_1"), "a hash that isn't the bytes'")
        XCTAssertNil(PlanqueClient.ChromeScreenshot.read(answer(Data("<html>".utf8) + Data(repeating: 1, count: 40)), step: "st_1"), "not WebP")
        XCTAssertNil(PlanqueClient.ChromeScreenshot.read(answer(webp(PlanqueClient.ChromeScreenshot.largest + 1)), step: "st_1"), "over 120 KB")
        XCTAssertNil(PlanqueClient.ChromeScreenshot.read(answer(image, image: "not base64url!"), step: "st_1"), "not base64url")
        XCTAssertNil(PlanqueClient.ChromeScreenshot.read(answer(image, at: "yesterday"), step: "st_1"), "no time")
        XCTAssertNil(PlanqueClient.ChromeScreenshot.read(Data("{}".utf8), step: "st_1"), "not the shape")
    }

    private func jpeg(_ size: Int = 64) -> Data {
        var d = Data([0xFF, 0xD8, 0xFF, 0xE0])
        d.append(Data(repeating: 7, count: size - 4))
        return d
    }

    private func hostedAnswer(_ image: Data, hosted: Bool? = true, type: String? = "image/jpeg") -> Data {
        var body: [String: Any] = ["step": "st_1", "run": "r1", "taken_at": "2026-12-10T17:20:00Z",
                                   "sha256": SHA256.hash(data: image).map { String(format: "%02x", $0) }.joined(),
                                   "image": ChromePairing.base64URL(image)]
        if let hosted { body["hosted"] = hosted }
        if let type { body["type"] = type }
        return try! JSONSerialization.data(withJSONObject: body)
    }

    /// planque's hosted browser keeps a JPEG after a step that acted, and says so (`hosted: true`, `type: "image/jpeg"`).
    /// The iPhone and iPad dropped every one of them while only WebP was read. Each kind is only what it says.
    func testTheHostedBrowsersJPEGIsReadAndNeitherKindPassesForTheOther() throws {
        let shot = try XCTUnwrap(PlanqueClient.ChromeScreenshot.read(hostedAnswer(jpeg()), step: "st_1"), "a hosted JPEG is read")
        XCTAssertTrue(shot.hosted)
        XCTAssertEqual(shot.image, jpeg())
        XCTAssertFalse(try XCTUnwrap(PlanqueClient.ChromeScreenshot.read(answer(webp()), step: "st_1")).hosted, "a paired Chrome's WebP")
        XCTAssertNil(PlanqueClient.ChromeScreenshot.read(answer(jpeg()), step: "st_1"), "a JPEG not marked hosted")
        XCTAssertNil(PlanqueClient.ChromeScreenshot.read(hostedAnswer(webp()), step: "st_1"), "a WebP marked hosted")
        XCTAssertNil(PlanqueClient.ChromeScreenshot.read(hostedAnswer(jpeg(), type: nil), step: "st_1"), "hosted with no type")
        XCTAssertNil(PlanqueClient.ChromeScreenshot.read(hostedAnswer(jpeg(), type: "image/png"), step: "st_1"), "hosted, another type")
        XCTAssertNil(PlanqueClient.ChromeScreenshot.read(hostedAnswer(jpeg(PlanqueClient.ChromeScreenshot.largest + 1)), step: "st_1"), "over 120 KB")
    }

    func testAnAnswerForAnotherStepIsNotShown() {
        let image = webp()
        XCTAssertNotNil(PlanqueClient.ChromeScreenshot.read(answer(image), step: "st_1"))
        XCTAssertNil(PlanqueClient.ChromeScreenshot.read(answer(image), step: "st_2"), "a misrouted answer is never shown under another step")
    }

    func testTheHashMayBeInCapitals() {
        let image = webp()
        let upper = SHA256.hash(data: image).map { String(format: "%02X", $0) }.joined()
        XCTAssertNotNil(PlanqueClient.ChromeScreenshot.read(answer(image, sha: upper), step: "st_1"))
    }

    func testAnOperationsListKeepsItsOrderAndLeavesOutWhatIsNotAPicture() throws {
        let json = """
        {"shots":[{"step":"op_1.1","taken_at":"2026-11-22T17:20:00Z","sha256":"aa"},
                  {"step":"","taken_at":"2026-11-22T17:21:00Z"},
                  {"step":"op_1.2","taken_at":"yesterday"},
                  {"taken_at":"2026-11-22T17:22:00Z"},
                  {"step":"op_1.3","taken_at":"2026-11-22T17:23:00Z","sha256":"bb"}]}
        """
        let shots = try XCTUnwrap(PlanqueClient.ChromeShotRef.readList(Data(json.utf8)))
        XCTAssertEqual(shots.map(\.step), ["op_1.1", "op_1.3"])
        XCTAssertEqual(PlanqueClient.ChromeShotRef.readList(Data(#"{"shots":[]}"#.utf8)), [])
        XCTAssertNil(PlanqueClient.ChromeShotRef.readList(Data("{}".utf8)), "not the shape")
        XCTAssertNil(PlanqueClient.ChromeShotRef.readList(Data("nope".utf8)))
    }

    func testTheCloudBrowsersPicturesAreMarkedAndAChromesAreNot() throws {
        // planque's list, as it answers: `hosted` only on a cloud browser's picture, absent on a paired Chrome's.
        let json = """
        {"shots":[{"step":"op_1.1","taken_at":"2026-11-22T17:20:00Z","sha256":"aa","hosted":true},
                  {"step":"op_1.2","taken_at":"2026-11-22T17:21:00Z","sha256":"bb"},
                  {"step":"op_1.3","taken_at":"2026-11-22T17:22:00Z","sha256":"cc","hosted":false},
                  {"step":"op_1.4","taken_at":"2026-11-22T17:23:00Z","sha256":"dd","hosted":"true"}]}
        """
        let shots = try XCTUnwrap(PlanqueClient.ChromeShotRef.readList(Data(json.utf8)))
        XCTAssertEqual(shots.map(\.step), ["op_1.1", "op_1.2", "op_1.3", "op_1.4"], "a mark that doesn't read never drops the picture")
        XCTAssertEqual(shots.map(\.hosted), [true, false, false, false], "only true is the cloud browser's")
        XCTAssertEqual(shots.map(\.mark), [Words.Chrome.shotFromCloud, nil, nil, nil])
        XCTAssertFalse(Words.Chrome.shotFromCloud.isEmpty)
        XCTAssertEqual(PlanqueClient.ChromeShotRef.mark(hosted: true), Words.Chrome.shotFromCloud)
        XCTAssertNil(PlanqueClient.ChromeShotRef.mark(hosted: false), "a paired Chrome's picture carries no line")
    }
}
