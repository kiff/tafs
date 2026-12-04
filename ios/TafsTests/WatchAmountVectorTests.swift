import XCTest
@testable import Tafs

/// What a watch may keep, against the shared vector (vectors/watch-amounts.json, which Wear OS's `AmountsTest` reads too):
/// `WatchAmount`'s currencies are the vector's, list for list, and every case strips as the vector says, so "with any amount
/// written with a currency sign, code or name it knows taken out" is one promise on both watches.
final class WatchAmountVectorTests: XCTestCase {
    private struct Vector: Decodable {
        struct Case: Decodable {
            let `in`: String
            let out: String
        }
        struct HasAmount: Decodable {
            let yes: [String]
            let no: [String]
        }
        let codes: [String]
        let codesLeftOut: [String: String]
        let codesCapitalsOnly: [String: String]
        let marks: [String]
        let words: [String]
        let wordsAfter: [String]
        let joinedAfter: [String]
        let multipliers: [String]
        let cases: [Case]
        let hasAmount: HasAmount
    }

    private func vector() throws -> Vector {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("vectors/watch-amounts.json")
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        return try decoder.decode(Vector.self, from: Data(contentsOf: url))
    }

    /// The currencies are the vector's, in its order, so a currency added there and not here (or the reverse) fails.
    func testTheCurrenciesAreTheVectors() throws {
        let v = try vector()
        XCTAssertEqual(WatchAmount.codes, v.codes)
        XCTAssertEqual(WatchAmount.marks, v.marks)
        XCTAssertEqual(WatchAmount.words, v.words)
        XCTAssertEqual(WatchAmount.wordsAfter, v.wordsAfter)
        XCTAssertEqual(WatchAmount.joinedAfter, v.joinedAfter)
        XCTAssertEqual(WatchAmount.multipliers, v.multipliers)
        XCTAssertTrue(Set(v.codesLeftOut.keys).isDisjoint(with: v.codes), "a code left out as a word isn't matched")
        XCTAssertEqual(Set(WatchAmount.codesCapitalsOnly), Set(v.codesCapitalsOnly.keys))
    }

    func testEveryCaseStripsAsTheVectorSays() throws {
        for c in try vector().cases {
            XCTAssertEqual(WatchAmount.strip(c.in), c.out, c.in)
        }
    }

    func testOnlyAnAmountCountsAsTakenOut() throws {
        let v = try vector()
        for words in v.hasAmount.yes { XCTAssertTrue(WatchAmount.hasAmount(words), words) }
        for words in v.hasAmount.no { XCTAssertFalse(WatchAmount.hasAmount(words), words) }
    }
}
