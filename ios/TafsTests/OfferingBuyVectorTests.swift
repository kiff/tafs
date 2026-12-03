import XCTest
@testable import Tafs

/// The shared buy vector (vectors/offering-buy.json, signed by qa-kiff), the App Store's cases: each starts from a
/// contract's answer with its JSON pointers set and removed, and says what each item draws and what the tap buys, given
/// what this Apple Account holds. The iPhone and iPad draw and buy by `Offering.draw` and `Offering.tap`, so these cases
/// run against the very rules the plan cards and `AppModel.subscribe` use.
final class OfferingBuyVectorTests: XCTestCase {
    private var root: URL {
        URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    }

    func testTheAppStoreCasesOfTheBuyVector() throws {
        let vector = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent("vectors/offering-buy.json"))) as? [String: Any])
        let cases = try XCTUnwrap(vector["cases"] as? [[String: Any]])
        let apple = cases.filter { ($0["contract"] as? String)?.contains("kiff-offering-apple") == true }
        XCTAssertGreaterThanOrEqual(apple.count, 8, "the App Store's cases")
        for c in apple {
            let name = try XCTUnwrap(c["name"] as? String)
            let contract = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent(try XCTUnwrap(c["contract"] as? String)))) as? [String: Any])
            var answer: Any = try XCTUnwrap(contract["answer"])
            for (pointer, value) in (c["set"] as? [String: Any]) ?? [:] { answer = Self.setting(answer, Self.path(pointer), to: value) }
            for pointer in (c["remove"] as? [String]) ?? [] { answer = Self.setting(answer, Self.path(pointer), to: nil) }
            let offering = try KIFFClient.decoder.decode(Offering.self, from: JSONSerialization.data(withJSONObject: answer))
            let expect = try XCTUnwrap(c["expect"] as? [String: Any], name)
            for (id, drawn) in try XCTUnwrap(expect["draw"] as? [String: String], name) {
                let item = try XCTUnwrap(offering.items.first { $0.id == id }, "\(name): \(id) listed")
                XCTAssertEqual(offering.draw(item).rawValue, drawn, "\(name): \(id)")
            }
            let store = try XCTUnwrap(c["store"] as? [String: Any], name)
            let owns = store["owns"] as? String
            let tapped = try XCTUnwrap(c["tap"] as? String, name)
            let wanted = try XCTUnwrap(expect["tap"] as? [String: Any], name)
            let got: Offering.Tap = offering.items.first { $0.id == tapped }.map { offering.tap($0, owns: owns) } ?? .nothing("not_drawn")
            switch wanted["do"] as? String {
            case "purchase": XCTAssertEqual(got, .purchase(try XCTUnwrap(wanted["product"] as? String)), name)
            case "replace":
                XCTAssertEqual(got, .replace(from: try XCTUnwrap(wanted["from"] as? String), to: try XCTUnwrap(wanted["to"] as? String)), name)
            case "nothing": XCTAssertEqual(got, .nothing(try XCTUnwrap(wanted["why"] as? String)), name)
            default: XCTFail("\(name): an unknown expected tap")
            }
        }
    }

    /// An RFC 6901 pointer's tokens ("/items/1/buy" → ["items", "1", "buy"]), with ~1 and ~0 read back.
    private static func path(_ pointer: String) -> [String] {
        pointer.split(separator: "/", omittingEmptySubsequences: false).dropFirst()
            .map { $0.replacingOccurrences(of: "~1", with: "/").replacingOccurrences(of: "~0", with: "~") }
    }

    /// `doc` with the value at `path` set, or removed when `value` is nil.
    private static func setting(_ doc: Any, _ path: [String], to value: Any?) -> Any {
        guard let key = path.first else { return value ?? doc }
        let rest = Array(path.dropFirst())
        if var object = doc as? [String: Any] {
            if rest.isEmpty { object[key] = value } else { object[key] = setting(object[key] ?? [String: Any](), rest, to: value) }
            return object
        }
        if var list = doc as? [Any], let i = Int(key), list.indices.contains(i) {
            if rest.isEmpty {
                if let value { list[i] = value } else { list.remove(at: i) }
            } else {
                list[i] = setting(list[i], rest, to: value)
            }
            return list
        }
        return doc
    }
}
