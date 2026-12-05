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
            /// The person's country (ISO 3166); the United States when the case names none.
            let region: String?
        }
        struct Platform: Decodable {
            let marks: [String]
            let cases: [Case]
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
        let platform: Platform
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
        XCTAssertEqual(Set(WatchAmount.codesLeftOut), Set(v.codesLeftOut.keys))
        XCTAssertEqual(WatchAmount.platformMarks, v.platform.marks)
    }

    func testEveryCaseStripsAsTheVectorSays() throws {
        for c in try vector().cases {
            XCTAssertEqual(WatchAmount.strip(c.in, region: c.region ?? "US"), c.out, c.in)
        }
    }

    /// The cases that need the platform's currency data (Foundation's Locale), each in its person's country: "R50" is rand
    /// in South Africa, and "P1" a label everywhere.
    func testEveryPlatformCaseStripsAsTheVectorSays() throws {
        for c in try vector().platform.cases {
            XCTAssertEqual(WatchAmount.strip(c.in, region: c.region ?? "US"), c.out, "\(c.region ?? "US"): \(c.in)")
        }
    }

    /// A code only the platform knows counts in capitals only, and a code left out as a word never counts.
    func testThePlatformsCodesKeepTheFloorsRules() {
        XCTAssertFalse(PlatformCurrencies.codes.isEmpty)
        for code in WatchAmount.codesLeftOut {
            XCTAssertEqual(WatchAmount.strip("Send \(code) 3 today", region: "US"), "Send \(code) 3 today", code)
        }
    }

    func testOnlyAnAmountCountsAsTakenOut() throws {
        let v = try vector()
        for words in v.hasAmount.yes { XCTAssertTrue(WatchAmount.hasAmount(words, region: "US"), words) }
        for words in v.hasAmount.no { XCTAssertFalse(WatchAmount.hasAmount(words, region: "US"), words) }
    }
}
