import XCTest
@testable import Tafs

/// The shared plan-cards vector (vectors/plan-cards.json), the App Store's cases: each starts from a case of the buy vector
/// (its contract's answer, its pointers and its store), may set and remove more pointers, and says which products the App
/// Store priced and which it gives no period. Each card's slot, price, heading and lines run against the rules the cards
/// draw by: `PlanCards.slot`, `PlanCards.priced`, `PlanCards.builds` and `PlanCards.adds`.
@MainActor
final class PlanCardsVectorTests: XCTestCase {
    private var root: URL {
        URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    }

    private func json(_ file: String) throws -> [String: Any] {
        try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent(file))) as? [String: Any], file)
    }

    func testTheAppStoreCasesOfThePlanCardsVector() throws {
        let buy = try XCTUnwrap(try json("vectors/offering-buy.json")["cases"] as? [[String: Any]])
        let cases = try XCTUnwrap(try json("vectors/plan-cards.json")["cases"] as? [[String: Any]])
        var apple = 0
        for c in cases {
            let name = try XCTUnwrap(c["name"] as? String)
            let from = try XCTUnwrap(c["from"] as? String, name)
            let base = try XCTUnwrap(buy.first { $0["name"] as? String == from }, "\(name): its buy case")
            var answer: Any = try XCTUnwrap(try json(try XCTUnwrap(base["contract"] as? String, name))["answer"])
            // The buy case's pointers first, then this case's: set, then remove, in the order given.
            for step in [base, c] {
                for (pointer, value) in (step["set"] as? [String: Any]) ?? [:] { answer = try Self.setting(answer, Self.path(pointer), to: value, at: pointer) }
                for pointer in (step["remove"] as? [String]) ?? [] { answer = try Self.setting(answer, Self.path(pointer), to: nil, at: pointer) }
            }
            guard (answer as? [String: Any])?["channel"] as? String == "apple" else { continue }
            apple += 1
            let offering = try KIFFClient.decoder.decode(Offering.self, from: JSONSerialization.data(withJSONObject: answer))
            // What the App Store priced: the case's `priced` ids, else every product KIFF names; `no_period` of those get none.
            let named = offering.items.compactMap(\.product)
            let priced = (c["priced"] as? [String]) ?? named
            let noPeriod = Set((c["no_period"] as? [String]) ?? [])
            var products: [String: StoreProduct] = [:]
            for id in priced {
                products[id] = StoreProduct(id: id, displayName: id, displayPrice: "€1",
                                            subscription: noPeriod.contains(id) ? nil : .init(period: "month"))
            }
            let expect = try XCTUnwrap(c["expect"] as? [String: Any], name)
            let wanted = try XCTUnwrap(expect["cards"] as? [[String: Any]], name)
            let plans = offering.plans
            XCTAssertEqual(plans.map(\.id), wanted.compactMap { $0["id"] as? String }, "\(name): the cards")
            guard plans.count == wanted.count else { continue }
            for (i, plan) in plans.enumerated() {
                let want = wanted[i]
                let before = i > 0 ? plans[i - 1] : nil
                let product = PlanCards.priced(plan, in: offering, products: products)
                XCTAssertEqual(PlanCards.slot(plan, in: offering, priced: product).rawValue, want["slot"] as? String, "\(name): \(plan.id)'s slot")
                XCTAssertEqual(product == nil ? nil : "store", want["price"] as? String, "\(name): \(plan.id)'s price")
                let builds = before.map { PlanCards.builds(plan, on: $0) } ?? false
                // The heading only over something: a plan that builds on the one before and adds nothing draws neither.
                XCTAssertEqual(builds && !PlanCards.adds(plan, to: before).isEmpty ? before?.id : nil, want["everything_in"] as? String, "\(name): \(plan.id)'s heading")
                XCTAssertEqual(builds ? PlanCards.adds(plan, to: before) : plan.included, want["lines"] as? [String] ?? [], "\(name): \(plan.id)'s lines")
            }
            if let none = expect["none"] as? Bool {
                XCTAssertEqual(plans.isEmpty && offering.words.none != nil, none, "\(name): KIFF's line in the plans' place")
            }
        }
        // Every App Store case the vector holds, and at least the 22 it held when this was written.
        XCTAssertGreaterThanOrEqual(apple, 22, "the App Store's cases")
    }

    /// An RFC 6901 pointer's tokens ("/items/1/buy" → ["items", "1", "buy"]), with ~1 and ~0 read back.
    private static func path(_ pointer: String) -> [String] {
        pointer.split(separator: "/", omittingEmptySubsequences: false).dropFirst()
            .map { $0.replacingOccurrences(of: "~1", with: "/").replacingOccurrences(of: "~0", with: "~") }
    }

    private struct NoTarget: Error, CustomStringConvertible {
        let pointer: String
        var description: String { "no \(pointer)" }
    }

    /// `doc` with the value at `path` set, or removed when `value` is nil; a pointer that names nothing throws, as the
    /// reference walk does, so a case that no longer matches its contract fails instead of running unchanged.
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
