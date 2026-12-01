import XCTest
@testable import Tafs

/// Account › Brand › Change: what the check is sent, what the sign sheet lists, and which words a refusal shows.
@MainActor
final class BrandEditTests: XCTestCase {
    private func answer(_ file: String) throws -> JCS.Value {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("contracts/\(file)")
        return try XCTUnwrap(try JCS.parse(Data(contentsOf: url))["answer"])
    }

    /// A draft from the signed kit sends back exactly the signed form's members: changing nothing and checking gives the
    /// same kit_sha256.
    func testADraftFromTheSignedKitSendsItsSignedForm() throws {
        let brand = try TafsCloud.Brand.read(try JCS.canonical(try answer("brand-kit.json")))
        let kit = try XCTUnwrap(brand.kit)
        XCTAssertEqual(BrandDraft(kit).fields, kit.signedForm, "unchanged, the draft is the form that was signed")
        XCTAssertEqual(TafsCloud.Brand.sha256(BrandDraft(kit).fields), kit.kitSHA256)
    }

    /// A first kit starts empty, with no logo, and every member present for tafs cloud to check.
    func testAFirstDraftIsEmptyWithEveryMember() {
        let draft = BrandDraft(nil)
        guard case .object(let o) = draft.fields else { return XCTFail() }
        XCTAssertEqual(Set(o.keys), ["name", "signature", "company", "footer", "colours", "links", "logo_sha256"])
        XCTAssertEqual(o["logo_sha256"]?.string, "")
        XCTAssertEqual(o["links"]?.array?.count, 0)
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
}
