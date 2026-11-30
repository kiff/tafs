import XCTest
@testable import Tafs

/// The phone's half of pairing by QR, against the vectors the extension's tests read too
/// (vectors/chrome-qr-pairing.json, written apart in Python): the code read from the QR and from the typed fallback, Chrome's
/// proof checked, this phone's proof and the match code made exactly as Chrome makes them.
final class ChromeQRPairingTests: XCTestCase {
    private func vector(_ name: String) throws -> [String: Any] {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("vectors/\(name)")
        return try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
    }

    func testTheQRVectorsReadAndMatch() throws {
        let v = try vector("chrome-qr-pairing.json"), keys = try vector("chrome-pairing.json")
        let chrome = try XCTUnwrap(ChromePairing.base64URLDecoded(try XCTUnwrap(keys["chrome_key"] as? String)))
        let phone = try XCTUnwrap(ChromePairing.base64URLDecoded(try XCTUnwrap(keys["phone_key"] as? String)))
        let offer = try XCTUnwrap(keys["kiff_offer"] as? String)
        for form in ["qr", "typed"] {
            let f = try XCTUnwrap(v[form] as? [String: Any])
            let text = try XCTUnwrap(f["text"] as? String)
            let code = try XCTUnwrap(form == "qr" ? ChromePairing.QR.code(qr: text) : ChromePairing.QR.code(typed: text), form)
            XCTAssertEqual(code.lookup, f["lookup"] as? String, form)
            XCTAssertEqual(code.secret, f["secret"] as? String, form)
            XCTAssertTrue(ChromePairing.QR.extensionProofHolds(code, chromeKey: chrome, proof: try XCTUnwrap(f["extension_proof"] as? String)), form)
            XCTAssertTrue(ChromePairing.QR.extensionProofHolds(code, chromeKey: chrome, proof: try XCTUnwrap(f["extension_proof_with_kiff_offer"] as? String), kiffOffer: offer), form)
            XCTAssertFalse(ChromePairing.QR.extensionProofHolds(code, chromeKey: phone, proof: try XCTUnwrap(f["extension_proof"] as? String)), "\(form): another key's proof")
            XCTAssertEqual(ChromePairing.QR.phoneProof(code, phoneKey: phone, chromeKey: chrome), f["phone_proof"] as? String, form)
            XCTAssertEqual(ChromePairing.QR.matchCode(code, chromeKey: chrome, phoneKey: phone), f["match_code"] as? String, form)
            if let other = f["match_code_with_another_phone_key"] as? String {
                // Another phone's key (the vector uses Chrome's own) gives another code: a swapped key shows on both screens.
                XCTAssertEqual(ChromePairing.QR.matchCode(code, chromeKey: chrome, phoneKey: chrome), other, form)
                XCTAssertNotEqual(other, f["match_code"] as? String, form)
            }
        }
        XCTAssertEqual(String(ChromePairing.alphabet), v["alphabet"] as? String, "the code alphabet")
        XCTAssertEqual(String(ChromePairing.QR.matchAlphabet), v["match_alphabet"] as? String, "the match code's alphabet")
    }

    /// A pairing claimed from a code Chrome showed checks and proves with the QR forms, which bind the lookup; one the phone
    /// opened keeps the forms it always had. The same secret and keys give different proofs in each.
    @MainActor
    func testAClaimedPairingUsesTheQRProofs() throws {
        let v = try vector("chrome-qr-pairing.json"), keys = try vector("chrome-pairing.json")
        let chrome = try XCTUnwrap(ChromePairing.base64URLDecoded(try XCTUnwrap(keys["chrome_key"] as? String)))
        let phone = try XCTUnwrap(ChromePairing.base64URLDecoded(try XCTUnwrap(keys["phone_key"] as? String)))
        let f = try XCTUnwrap(v["typed"] as? [String: Any])
        let lookup = try XCTUnwrap(f["lookup"] as? String), secret = try XCTUnwrap(f["secret"] as? String)
        let qr = AppModel.ChromePairingInProgress(pairing: "pr_1", lookup: lookup, secret: secret, qr: true)
        XCTAssertTrue(qr.extensionProofHolds(key: chrome, proof: try XCTUnwrap(f["extension_proof"] as? String), kiffOffer: ""))
        XCTAssertEqual(qr.phoneProof(phoneKey: phone, chromeKey: chrome), f["phone_proof"] as? String)
        let phones = AppModel.ChromePairingInProgress(pairing: "pr_1", lookup: lookup, secret: secret)
        XCTAssertFalse(phones.extensionProofHolds(key: chrome, proof: try XCTUnwrap(f["extension_proof"] as? String), kiffOffer: ""),
                       "the QR proof isn't the phone code's")
        XCTAssertEqual(phones.phoneProof(phoneKey: phone, chromeKey: chrome), ChromePairing.phoneProof(secret: secret, phoneKey: phone, chromeKey: chrome))
        XCTAssertNotEqual(phones.phoneProof(phoneKey: phone, chromeKey: chrome), qr.phoneProof(phoneKey: phone, chromeKey: chrome))
    }

    /// Only the code's own text is read: a URL, another version or a character outside the alphabet is no code.
    func testOnlyAPairingCodeIsRead() {
        XCTAssertNil(ChromePairing.QR.code(qr: "https://evil.example/TAFS-PAIR:1:K7QF29XMDPQRT.23456789ABCDEFGHJKMNPQRSTVW"))
        XCTAssertNil(ChromePairing.QR.code(qr: "TAFS-PAIR:2:K7QF29XMDPQRT.23456789ABCDEFGHJKMNPQRSTVW"))
        XCTAssertNil(ChromePairing.QR.code(qr: "TAFS-PAIR:1:K7QF29XMDPQRU.23456789ABCDEFGHJKMNPQRSTVW"))
        XCTAssertNil(ChromePairing.QR.code(qr: "TAFS-PAIR:1:K7QF29XMDPQR.23456789ABCDEFGHJKMNPQRSTVW"))
        XCTAssertNotNil(ChromePairing.QR.code(typed: "k7qf 29xm-dpqr stvw-xyz2-3456-7"), "typed, any case and spacing")
        XCTAssertNil(ChromePairing.QR.code(typed: "K7QF-29XM-DPQR-STVW-XYZ2-3456"), "a typed code a character short")
    }
}
