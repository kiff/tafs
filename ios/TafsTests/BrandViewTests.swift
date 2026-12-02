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

    /// Signing sends exactly the bytes signed, with the approval key's header, to tafs cloud; a check that isn't signable is
    /// never offered to `sign` and nothing is sent.
    func testAKitIsPutOnlyAsSignedAndOnlyWhenSignable() async throws {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("contracts/brand-kit-check.json")
        let vector = try XCTUnwrap(try JCS.parse(Data(contentsOf: url))["answer"]?["answer"])
        let check = try XCTUnwrap(try TafsCloud.BrandCheck.read(try JCS.canonical(vector)))
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let cloud = TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: URLSession(configuration: config))
        StubProtocol.responses["PUT /v1/brand"] = (200, #"{"kit":null}"#)
        StubProtocol.responses["GET /v1/brand"] = (200, #"{"kit":null,"own_hosts":[],"limits":{},"words":{}}"#)
        StubProtocol.sent = []
        var signed: [(String, String, Data)] = []
        _ = try await cloud.putBrand(check) { method, path, body in
            signed.append((method, path, body))
            return "t=2026-12-01T12:00:00Z,v1=sig"
        }
        XCTAssertEqual(signed.count, 1)
        XCTAssertEqual(signed.first?.0, "PUT")
        XCTAssertEqual(signed.first?.1, "/v1/brand")
        let put = try XCTUnwrap(StubProtocol.sent.first { $0.httpMethod == "PUT" })
        XCTAssertEqual(put.value(forHTTPHeaderField: "KIFF-Device-Signature"), "t=2026-12-01T12:00:00Z,v1=sig")
        XCTAssertEqual(put.httpBody, signed.first?.2, "the bytes signed are the bytes sent")

        // Not signable (a host that isn't the form's): never signed, nothing sent.
        guard case .object(var a) = vector else { return XCTFail() }
        a["hosts_ascii"] = .array([.string("evil.example"), .string("play.google.com")])
        let elsewhere = try XCTUnwrap(try TafsCloud.BrandCheck.read(try JCS.canonical(.object(a))))
        StubProtocol.sent = []
        var asked = false
        do {
            _ = try await cloud.putBrand(elsewhere) { _, _, _ in asked = true; return "x" }
            XCTFail("an unsignable check was put")
        } catch {}
        XCTAssertFalse(asked)
        XCTAssertTrue(StubProtocol.sent.isEmpty)
    }
}
