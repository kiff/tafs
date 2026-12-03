import XCTest
@testable import Tafs

/// The shared buy vector (vectors/offering-buy.json), the App Store's cases: each starts from a
/// contract's answer with its JSON pointers set and removed, and says what each item draws and what the tap buys, given
/// what this Apple Account holds. The iPhone and iPad draw and buy by `Offering.draw` and `Offering.tap`, so these cases
/// run against the very rules the plan cards and `AppModel.subscribe` use.
@MainActor
final class OfferingBuyVectorTests: XCTestCase {
    private var root: URL {
        URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    }

    func testTheAppStoreCasesOfTheBuyVector() throws {
        let vector = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent("vectors/offering-buy.json"))) as? [String: Any])
        let cases = try XCTUnwrap(vector["cases"] as? [[String: Any]])
        // Each case's answer, its pointers applied; the App Store's are those whose answer's channel is `apple`.
        var apple: [(name: String, entry: [String: Any], offering: Offering)] = []
        for c in cases {
            let name = try XCTUnwrap(c["name"] as? String)
            let contract = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent(try XCTUnwrap(c["contract"] as? String)))) as? [String: Any])
            var answer: Any = try XCTUnwrap(contract["answer"])
            for (pointer, value) in (c["set"] as? [String: Any]) ?? [:] { answer = try Self.setting(answer, Self.path(pointer), to: value, at: pointer) }
            for pointer in (c["remove"] as? [String]) ?? [] { answer = try Self.setting(answer, Self.path(pointer), to: nil, at: pointer) }
            guard (answer as? [String: Any])?["channel"] as? String == "apple" else { continue }
            apple.append((name, c, try KIFFClient.decoder.decode(Offering.self, from: JSONSerialization.data(withJSONObject: answer))))
        }
        XCTAssertEqual(apple.count, 16, "the App Store's cases, every one of them")
        for (name, c, offering) in apple {
            let expect = try XCTUnwrap(c["expect"] as? [String: Any], name)
            // The whole map: an item the case doesn't list must draw nothing.
            let drawWanted = try XCTUnwrap(expect["draw"] as? [String: String], name)
            for id in drawWanted.keys { XCTAssertNotNil(offering.items.first { $0.id == id }, "\(name): \(id) listed") }
            for item in offering.items {
                XCTAssertEqual(offering.draw(item).rawValue, drawWanted[item.id] ?? "none", "\(name): \(item.id)")
            }
            let store = try XCTUnwrap(c["store"] as? [String: Any], name)
            let owns = store["owns"] as? String
            let tapped = try XCTUnwrap(c["tap"] as? String, name)
            let tapWanted = try XCTUnwrap(expect["tap"] as? [String: Any], name)
            let got: Offering.Tap = offering.items.first { $0.id == tapped }.map { offering.tap($0, owns: owns) } ?? .nothing("not_drawn")
            switch tapWanted["do"] as? String {
            case "purchase": XCTAssertEqual(got, .purchase(try XCTUnwrap(tapWanted["product"] as? String)), name)
            case "replace":
                XCTAssertEqual(got, .replace(from: try XCTUnwrap(tapWanted["from"] as? String), to: try XCTUnwrap(tapWanted["to"] as? String)), name)
            case "nothing": XCTAssertEqual(got, .nothing(try XCTUnwrap(tapWanted["why"] as? String)), name)
            default: XCTFail("\(name): an unknown expected tap")
            }
        }
    }

    /// An RFC 6901 pointer's tokens ("/items/1/buy" → ["items", "1", "buy"]), with ~1 and ~0 read back.
    private static func path(_ pointer: String) -> [String] {
        pointer.split(separator: "/", omittingEmptySubsequences: false).dropFirst()
            .map { $0.replacingOccurrences(of: "~1", with: "/").replacingOccurrences(of: "~0", with: "~") }
    }

    /// A case's pointer that names nothing in its contract's answer.
    private struct NoTarget: Error, CustomStringConvertible {
        let pointer: String
        var description: String { "no \(pointer)" }
    }

    /// `doc` with the value at `path` set, or removed when `value` is nil. As the reference walk does
    /// (runtime/test/offering-buy.test.ts), a pointer whose parent isn't there, an index past a list's end, or a remove
    /// of a key that isn't there throws: a case that no longer matches its contract fails, instead of running unchanged.
    private static func setting(_ doc: Any, _ path: [String], to value: Any?, at pointer: String) throws -> Any {
        guard let key = path.first else { throw NoTarget(pointer: pointer) }
        let rest = Array(path.dropFirst())
        if var object = doc as? [String: Any] {
            if rest.isEmpty {
                if value == nil, object[key] == nil { throw NoTarget(pointer: pointer) }
                object[key] = value
            } else {
                guard let child = object[key] else { throw NoTarget(pointer: pointer) }
                object[key] = try setting(child, rest, to: value, at: pointer)
            }
            return object
        }
        guard var list = doc as? [Any], let i = Int(key), list.indices.contains(i) else { throw NoTarget(pointer: pointer) }
        if rest.isEmpty {
            if let value { list[i] = value } else { list.remove(at: i) }
        } else {
            list[i] = try setting(list[i], rest, to: value, at: pointer)
        }
        return list
    }
}
