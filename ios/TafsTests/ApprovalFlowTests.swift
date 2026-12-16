import XCTest
@testable import Tafs

/// The shared approval flow (`contracts/flows/approval.json`), run against the iPhone's and iPad's own decisions: whether
/// Approve on a card is a tap or Face ID (`AppModel.approveIsTap`, from the card's `signs.takes`), and which of KIFF's
/// refusals the approval key signs again behind Face ID (`KIFFClient.signedAgainWithApprovalKey`). The codes in
/// `reports` are tafs cloud's to give (its own runner reads them); this checks what a phone does with them.
final class ApprovalFlowTests: XCTestCase {
    private func flow() throws -> [String: Any] {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("contracts/flows/approval.json")
        let root = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any]
        return try XCTUnwrap(root, "contracts/flows/approval.json reads as an object")
    }

    private func list(_ key: String) throws -> [[String: Any]] {
        try XCTUnwrap(try flow()[key] as? [[String: Any]], "approval.json has no \(key)")
    }

    /// The card's `signs` as tafs cloud would send it, read the way the app reads it.
    private func signs(takes: Any?) throws -> SetupComponent.Signs {
        var object: [String: Any] = [:]
        if let takes { object["takes"] = takes }
        return try JSONDecoder().decode(SetupComponent.Signs.self, from: JSONSerialization.data(withJSONObject: object))
    }

    /// What the phone does for a card: a tap only where every other condition holds, as on a card in an open window.
    private func phone(_ signs: SetupComponent.Signs) -> String {
        AppModel.approveIsTap(askKey: "window", signs: signs, windowAvailable: true, ownChrome: false) ? "tap" : "fingerprint"
    }

    func testEachCardIsATapOrTheFingerprintAsTheFlowSays() throws {
        let cards = try list("cards")
        XCTAssertFalse(cards.isEmpty)
        for card in cards {
            let id = card["id"] as? String ?? "?"
            let expect = try XCTUnwrap(card["expect"] as? [String: Any], "\(id): expect")
            let takes = expect["takes"].flatMap { $0 is NSNull ? nil : $0 }
            XCTAssertEqual(phone(try signs(takes: takes)), expect["phone"] as? String, id)
        }
    }

    /// The flow's rule: a phone taps only when the card says `takes: "tap"`. A tap also needs the step's window hint, a
    /// phone that may hold a window, and a grant that isn't the owner's own Chrome; without any one of them, Face ID.
    func testAPhoneTapsOnlyWhenTheCardSaysTap() throws {
        for takes in ["tap", "fingerprint", "Tap", "", "window", nil] as [String?] {
            let s = try signs(takes: takes)
            for key in ["window", "critical", nil] as [String?] {
                for available in [true, false] {
                    for chrome in [true, false] {
                        let tap = AppModel.approveIsTap(askKey: key, signs: s, windowAvailable: available, ownChrome: chrome)
                        XCTAssertEqual(tap, takes == "tap" && key == "window" && available && !chrome,
                                       "takes \(takes ?? "absent"), key \(key ?? "none"), window \(available), own Chrome \(chrome)")
                    }
                }
            }
        }
        XCTAssertFalse(AppModel.approveIsTap(askKey: "window", signs: nil, windowAvailable: true, ownChrome: false),
                       "a card with no signs promises no tap")
        // A `takes` of another shape reads as none, never as a tap.
        XCTAssertEqual(phone(try signs(takes: true)), "fingerprint")
        XCTAssertEqual(phone(try signs(takes: 1)), "fingerprint")
    }

    /// A refused report after which the flow says a phone uses its fingerprint is one the approval key signs again behind
    /// Face ID; a refusal for the signature itself (sent twice, missing, taken, unchecked) or a view-only device never is.
    func testAfterARefusalThePhoneSignsAgainWithItsFingerprintOnlyWhereTheFlowSays() throws {
        let reports = try list("reports")
        XCTAssertFalse(reports.isEmpty)
        var again = 0
        for report in reports {
            let id = report["id"] as? String ?? "?"
            let expect = try XCTUnwrap(report["expect"] as? [String: Any], "\(id): expect")
            guard let code = expect["code"] as? String else {
                XCTAssertNil(expect["phone"] as? String, "\(id): taken, nothing for the phone to do")
                continue
            }
            if expect["phone"] as? String == "fingerprint" {
                XCTAssertTrue(KIFFClient.signedAgainWithApprovalKey.contains(code), "\(id): \(code) is signed again behind Face ID")
                again += 1
            } else if code != KIFFClient.windowRequired {
                XCTAssertFalse(KIFFClient.signedAgainWithApprovalKey.contains(code), "\(id): \(code) is never signed again")
            }
        }
        XCTAssertGreaterThan(again, 0, "the flow names a refusal a phone signs again")
    }

    /// The flow's answer to what a phone does after tafs cloud's `window_required` (the window ended before the report): it
    /// signs nothing again, and the owner taps Approve again (`approve_again`). The card report is a plain send
    /// (`TafsCloud.approvalReport`), so its refusal shows on the card and the setup thread is read again. KIFF's own
    /// `window_required` on a call inside a running step is a different refusal: `KIFFClient` signs that once more behind Face ID.
    func testAfterTafsCloudsWindowRequiredThePhoneApprovesAgain() throws {
        XCTAssertEqual(((try flow()["open"] as? [[String: Any]]) ?? []).count, 0, "the flow's open question is answered")
        let ended = try list("reports").filter { ($0["expect"] as? [String: Any])?["code"] as? String == KIFFClient.windowRequired }
        XCTAssertFalse(ended.isEmpty)
        for report in ended {
            XCTAssertEqual((report["expect"] as? [String: Any])?["phone"] as? String, "approve_again", report["id"] as? String ?? "?")
        }
        XCTAssertTrue(KIFFClient.signedAgainWithApprovalKey.contains(KIFFClient.windowRequired), "KIFF's own, inside a running step")
    }
}
