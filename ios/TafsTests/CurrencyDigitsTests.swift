import XCTest
@testable import Tafs

/// ISO 4217's minor digits (`CurrencyDigits`), against the shared vector (vectors/currency-digits.json, which every app and
/// tafs cloud read): the table is the vector's, code for code, and every case reads as the vector says, so a limit is drawn
/// at the same digits, or not at all, on every app.
final class CurrencyDigitsTests: XCTestCase {
    private struct Vector: Decodable {
        struct Case: Decodable {
            let code: String
            let digits: Int?
        }
        let digits: [String: Int]
        let noDigits: [String]
        let cases: [Case]
    }

    private func vector() throws -> Vector {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("vectors/currency-digits.json")
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        return try decoder.decode(Vector.self, from: Data(contentsOf: url))
    }

    func testTheTableIsTheVectors() throws {
        let v = try vector()
        XCTAssertEqual(CurrencyDigits.table, v.digits)
        for code in v.noDigits { XCTAssertNil(CurrencyDigits.of(code), "\(code) has no digits") }
    }

    func testEveryCaseReadsAsTheVectorSays() throws {
        for c in try vector().cases {
            XCTAssertEqual(CurrencyDigits.of(c.code), c.digits, c.code)
            XCTAssertEqual(TafsCloud.Balance.Offer.minorDigits(c.code), c.digits, "the spend limit: \(c.code)")
        }
    }
}
