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
}
