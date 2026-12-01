import CryptoKit
import XCTest
@testable import Tafs

/// Account › Brand's screen: a colour is drawn only from tafs cloud's `#rrggbb`, and the logo only when its bytes hash to
/// the signed `logo_sha256`.
@MainActor
final class BrandViewTests: XCTestCase {
    func testAColourIsDrawnOnlyFromItsSixHexDigits() {
        XCTAssertNotNil(BrandView.colour("#ff9a1a"))
        XCTAssertNotNil(BrandView.colour("#111318"))
        for bad in ["ff9a1a", "#ff9a1", "#ff9a1a0", "#gg9a1a", "", "#"] {
            XCTAssertNil(BrandView.colour(bad), bad)
        }
    }

    func testTheLogoIsDrawnOnlyWhenItsBytesAreTheSignedOnes() {
        let bytes = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3])
        let sha = SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
        XCTAssertTrue(BrandView.logoMatches(bytes, sha256: sha))
        XCTAssertTrue(BrandView.logoMatches(bytes, sha256: sha.uppercased()), "hex in either case")
        XCTAssertFalse(BrandView.logoMatches(bytes + Data([0]), sha256: sha), "a byte appended is another picture")
        XCTAssertFalse(BrandView.logoMatches(bytes, sha256: ""))
    }

    /// The logo's path is built from the signed hash only: 64 lowercase hex digits, or nothing.
    func testTheLogoPathIsBuiltFromTheSignedHashOnly() {
        let sha = String(repeating: "ab", count: 32)
        XCTAssertEqual(BrandView.logoPath(sha), "/v1/brand/logo/\(sha)")
        for bad in ["", String(repeating: "AB", count: 32), String(repeating: "ab", count: 31), sha + "0",
                    "https://elsewhere.example/" + sha, "//elsewhere.example/x", "../../v1/me", String(repeating: "g", count: 64)] {
            XCTAssertNil(BrandView.logoPath(bad), bad)
        }
    }

    /// The session's token goes to tafs cloud's origin only: a path naming another host, port or scheme is refused before
    /// any request is made, whoever the caller is.
    func testTheTokenNeverLeavesTafsCloudsOrigin() async throws {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let cloud = TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: URLSession(configuration: config))
        StubProtocol.sent = []
        for path in ["https://elsewhere.example/v1/brand/logo/x", "//elsewhere.example/v1/brand", "https://cloud.test:8443/v1/brand",
                     "http://cloud.test/v1/brand", "https://cloud.test.elsewhere.example/v1/brand"] {
            do {
                _ = try await cloud.sendData("GET", path, body: Optional<[String: String]>.none)
                XCTFail("sent to \(path)")
            } catch {}
            do {
                _ = try await cloud.representation(path)
                XCTFail("read from \(path)")
            } catch {}
        }
        XCTAssertTrue(StubProtocol.sent.isEmpty, "no request made, so no token sent")

        // tafs cloud's own origin, by path or written out with its default port, still goes.
        let base = URL(string: "https://cloud.test")!
        XCTAssertTrue(TafsCloud.sameOrigin(URL(string: "/v1/brand", relativeTo: base)!, as: base))
        XCTAssertTrue(TafsCloud.sameOrigin(URL(string: "https://cloud.test:443/v1/brand")!, as: base))
        XCTAssertTrue(TafsCloud.sameOrigin(URL(string: "https://CLOUD.test/v1/brand")!, as: base))
        XCTAssertFalse(TafsCloud.sameOrigin(URL(string: "//elsewhere.example/x", relativeTo: base)!, as: base))
    }
}
