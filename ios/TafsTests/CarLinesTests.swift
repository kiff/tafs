import XCTest
@testable import Tafs

/// The car's words: a held call is named by the kind of what it asks, from its action alone, never its own words.
final class CarLinesTests: XCTestCase {
    func testAnActionReadsAsItsKind() {
        XCTAssertEqual(CarLines.kind(of: "refund"), .refund)
        XCTAssertEqual(CarLines.kind(of: "stripe.refund_payment"), .refund)
        XCTAssertEqual(CarLines.kind(of: "pay_invoice"), .payment)
        XCTAssertEqual(CarLines.kind(of: "grant_access"), .access)
        XCTAssertEqual(CarLines.kind(of: "cancel_subscription"), .cancellation)
        XCTAssertEqual(CarLines.kind(of: "create_return_label"), .shipment)
        XCTAssertEqual(CarLines.kind(of: "gmail.send_email"), .reply)
        XCTAssertEqual(CarLines.kind(of: "update_customer"), .change)
    }

    func testAnUnknownActionIsJustARequest() {
        XCTAssertEqual(CarLines.kind(of: "frobnicate"), .request)
        XCTAssertEqual(CarLines.kind(of: ""), .request)
    }
}
