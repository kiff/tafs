import SwiftUI
import XCTest
@testable import Tafs

/// Coach step 4b: what the app accepts of planque's watch, and nothing else (planque's `watch.go`).
final class RunWatchTests: XCTestCase {
    private let jpeg = Data([0xFF, 0xD8, 0xFF, 0xE0]) + Data(repeating: 1, count: 60)
    private func json(_ s: String) -> Data { Data(s.utf8) }
    private func read(_ status: Int, _ type: String?, step: String? = nil, at: String? = nil, _ body: Data) -> PlanqueClient.RunWatchFrame? {
        PlanqueClient.RunWatchFrame.read(status: status, contentType: type, step: step, at: at, body: body)
    }

    /// Watch the run is on, as planque's watch is: a cloud connection on KIFF, to whoever manages the taf, and only that
    /// case. Switched off, even that case is hidden.
    func testWatchTheRunIsOfferedOnlyForACloudConnectionToWhoeverManagesTheTaf() {
        XCTAssertTrue(RunWatch.on, "on, as planque's watch is")
        XCTAssertTrue(RunWatch.offered(way: "cloud", mode: .kiff, manages: true))
        XCTAssertFalse(RunWatch.offered(way: "cloud", mode: .kiff, manages: true, on: false))
        XCTAssertTrue(RunWatch.offered(way: "cloud", mode: .kiff, manages: true, on: true))
        XCTAssertFalse(RunWatch.offered(way: "chrome", mode: .kiff, manages: true, on: true))
        XCTAssertFalse(RunWatch.offered(way: "cloud", mode: .sample, manages: true, on: true))
        XCTAssertFalse(RunWatch.offered(way: "cloud", mode: .kiff, manages: false, on: true))
    }

    /// The watched page is drawn only while the app is in front and the screen isn't captured: inactive or in the
    /// background (the app-switcher snapshot iOS saves), or recorded, mirrored or on AirPlay, a plain cover takes its place.
    func testThePictureIsCoveredWhenTheAppIsntInFrontOrTheScreenIsCaptured() {
        XCTAssertTrue(RunWatchView.showsPicture(scene: .active, captured: false))
        XCTAssertFalse(RunWatchView.showsPicture(scene: .inactive, captured: false))
        XCTAssertFalse(RunWatchView.showsPicture(scene: .background, captured: false))
        XCTAssertFalse(RunWatchView.showsPicture(scene: .active, captured: true))
        XCTAssertFalse(RunWatchView.showsPicture(scene: .inactive, captured: true))
    }

    func testAPictureComesWithItsStep() throws {
        let step = Data("step 1 of 2: https://shop.example/cart".utf8).base64EncodedString()
        let frame = read(200, "image/jpeg", step: step, at: "2026-12-03T21:30:00Z", jpeg)
        XCTAssertEqual(frame, .picture(jpeg, step: "step 1 of 2: https://shop.example/cart", at: ISO8601DateFormatter().date(from: "2026-12-03T21:30:00Z")))
        // No step or time sent: the picture still shows, with no words under it.
        XCTAssertEqual(read(200, "image/jpeg", jpeg), .picture(jpeg, step: "", at: nil))
    }

    func testHeldIdleAndEnded() {
        XCTAssertEqual(read(200, "application/json", json(#"{"held":"look_payment","step":"step 2 of 2: https://shop.example/checkout","at":"x"}"#)),
                       .held(why: "look_payment", step: "step 2 of 2: https://shop.example/checkout"))
        XCTAssertEqual(read(200, "application/json", json(#"{"held":"look_uncovered"}"#)), .held(why: "look_uncovered", step: nil))
        XCTAssertEqual(read(200, "application/json", json(#"{"idle":true}"#)), .idle)
        XCTAssertEqual(read(404, "application/json", json(#"{"ended":true,"code":"browser_paused"}"#)), .ended)
        XCTAssertEqual(read(404, nil, Data()), .ended, "any 404 ends the watch")
        // Over 300 KB (another tool's picture): held, and the watch goes on.
        XCTAssertEqual(read(200, "image/jpeg", step: Data("step 1 of 2".utf8).base64EncodedString(),
                            jpeg + Data(repeating: 1, count: PlanqueClient.RunWatchFrame.largest)),
                       .held(why: "look_too_big", step: "step 1 of 2"))
    }

    func testAnythingElseIsNotShown() {
        XCTAssertNil(read(200, "image/jpeg", Data("<html>".utf8) + Data(repeating: 1, count: 40)), "not a JPEG")
        XCTAssertNil(read(200, "image/png", jpeg), "not JSON, not a JPEG")
        XCTAssertNil(read(200, "application/json", json("{}")), "not one of the answers")
        XCTAssertNil(read(500, "application/json", json(#"{"idle":true}"#)), "a failure")
    }

    @MainActor
    func testOnlyPlanquesOwnWatchLinkIsRead() {
        let planque = PlanqueClient(baseURL: URL(string: "https://planque.kiff.dev")!)
        XCTAssertTrue(planque.ownsRunWatchLink(URL(string: "https://planque.kiff.dev/browser/watch/ABC123")!))
        for other in ["https://elsewhere.example/browser/watch/ABC123", "http://planque.kiff.dev/browser/watch/ABC123",
                      "https://planque.kiff.dev/browser/view/ABC123", "https://planque.kiff.dev/browser/watch/ABC123?x=1",
                      "https://planque.kiff.dev/browser/watch/ABC123/frame", "https://planque.kiff.dev/browser/watch/"] {
            XCTAssertFalse(planque.ownsRunWatchLink(URL(string: other)!), other)
        }
    }
}
