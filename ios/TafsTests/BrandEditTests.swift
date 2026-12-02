import XCTest
import UIKit
@testable import Tafs

/// Account › Brand › Change: what the check is sent, what the sign sheet lists, and which words a refusal shows.
@MainActor
final class BrandEditTests: XCTestCase {
    private func answer(_ file: String) throws -> JCS.Value {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("contracts/\(file)")
        return try XCTUnwrap(try JCS.parse(Data(contentsOf: url))["answer"])
    }

    /// A draft from the signed kit (named links) sends back exactly the signed form's members: changing nothing and
    /// checking gives the same kit_sha256.
    func testADraftFromTheSignedKitSendsItsSignedForm() throws {
        let brand = try TafsCloud.Brand.read(try JCS.canonical(try answer("brand-kit-v2.json")))
        let kit = try XCTUnwrap(brand.kit)
        XCTAssertEqual(BrandDraft(kit).fields, kit.signedForm, "unchanged, the draft is the form that was signed")
        XCTAssertEqual(TafsCloud.Brand.sha256(BrandDraft(kit).fields), kit.kitSHA256)
    }

    /// A draft from a kit signed in the earlier form keeps every field but its links, which have no slot: the new form
    /// starts with none, and the sign sheet shows exactly what it signs.
    func testADraftFromAnEarlierKitKeepsEverythingButItsLinks() throws {
        let brand = try TafsCloud.Brand.read(try JCS.canonical(try answer("brand-kit.json")))
        let kit = try XCTUnwrap(brand.kit)
        XCTAssertEqual(kit.shape, 1)
        guard case .object(var drawn) = BrandDraft(kit).fields, case .object(var signed) = kit.signedForm else { return XCTFail() }
        XCTAssertEqual(drawn["links"], .object([:]))
        drawn["links"] = nil
        signed["links"] = nil
        XCTAssertEqual(drawn, signed)
    }

    /// A first kit starts empty, with no logo, and every member present for tafs cloud to check.
    func testAFirstDraftIsEmptyWithEveryMember() {
        let draft = BrandDraft(nil)
        guard case .object(let o) = draft.fields else { return XCTFail() }
        XCTAssertEqual(Set(o.keys), ["name", "signature", "company", "footer", "colours", "links", "logo_sha256"])
        XCTAssertEqual(o["logo_sha256"]?.string, "")
        XCTAssertEqual(o["links"], .object([:]), "named links, each absent while empty")
    }

    /// The sign sheet lists every footer of the signed form, in a stable order, as signed.
    func testTheSignSheetListsEveryFooterSigned() throws {
        let vector = try XCTUnwrap(try answer("brand-kit-check.json")["answer"])
        let check = try XCTUnwrap(try TafsCloud.BrandCheck.read(try JCS.canonical(vector)))
        let footers = BrandSignSheet.footers(check.signedForm)
        XCTAssertEqual(footers.map(\.0), ["en", "fr"])
        XCTAssertEqual(footers.last?.1, "Répondez à cet e-mail pour nous écrire.")
    }

    /// A refusal shows tafs cloud's own words when it sends them.
    func testARefusalShowsTafsCloudsWords() {
        var refused = TafsCloud.CloudError(status: 400, message: "Bad request")
        refused.words = "The accent and text colours are too close to read one on the other."
        XCTAssertEqual(BrandEditView.refusalLine(refused), refused.words)
        XCTAssertEqual(BrandEditView.refusalLine(TafsCloud.CloudError(status: 500, message: "down")), "down")
    }

    /// Approve is offered only for a signable check whose logo, if it has one, was drawn from verified bytes.
    func testApproveWaitsForASignableCheckAndAVerifiedLogo() throws {
        let vector = try XCTUnwrap(try answer("brand-kit-check.json")["answer"])
        let check = try XCTUnwrap(try TafsCloud.BrandCheck.read(try JCS.canonical(vector)))
        XCTAssertNil(BrandSignSheet.logoSHA(check.signedForm), "the vector has no logo")
        XCTAssertTrue(BrandSignSheet.approvable(check, logoVerified: true, busy: false))
        XCTAssertFalse(BrandSignSheet.approvable(check, logoVerified: false, busy: false), "a logo not yet verified")
        XCTAssertFalse(BrandSignSheet.approvable(check, logoVerified: true, busy: true))
        guard case .object(var a) = vector else { return XCTFail() }
        a["hosts_ascii"] = .array([.string("evil.example"), .string("play.google.com")])
        let elsewhere = try XCTUnwrap(try TafsCloud.BrandCheck.read(try JCS.canonical(.object(a))))
        XCTAssertFalse(BrandSignSheet.approvable(elsewhere, logoVerified: true, busy: false), "not signable")
    }

    /// A picked colour goes into the hex field as tafs cloud keeps it: `#rrggbb`, sRGB, lowercase. A colour outside sRGB is
    /// clamped, and a grey reads as its three equal parts; the hex drawn back from it is the same colour.
    func testAPickedColourIsWrittenAsTheHexThatsSigned() throws {
        XCTAssertEqual(BrandEditView.hex(UIColor(red: 1, green: 0x9a / 255, blue: 0x1a / 255, alpha: 1)), "#ff9a1a")
        XCTAssertEqual(BrandEditView.hex(UIColor(red: 0x11 / 255, green: 0x14 / 255, blue: 0x1b / 255, alpha: 1)), "#11141b")
        XCTAssertEqual(BrandEditView.hex(UIColor(white: 0.5, alpha: 1)), "#808080")
        XCTAssertEqual(BrandEditView.hex(UIColor(red: 0.2, green: 0.4, blue: 0.6, alpha: 0.3)), "#336699", "opacity is dropped")
        // Display P3's pure red is outside sRGB: clamped to sRGB's own, never P3's numbers sent as sRGB.
        let p3 = try XCTUnwrap(BrandEditView.hex(UIColor(displayP3Red: 1, green: 0, blue: 0, alpha: 1)))
        XCTAssertEqual(p3, "#ff0000")
        // Drawn back: the picker shows the field's hex, and picking that same colour writes the same hex.
        let drawn = try XCTUnwrap(BrandView.colour("#ff9a1a"))
        XCTAssertEqual(BrandEditView.hex(UIColor(drawn)), "#ff9a1a")
    }
}
