import Foundation

/// Where a part of Needs you stands in Home's answer: the name of its list (or `kiff_held` for KIFF's held calls), and its id there.
struct NeedsYouRef: Hashable, Decodable, Sendable {
    let list: String
    let id: String
}

/// Home's `needs_you_order`, each part read on its own: `refs` nil where Home sends none or something of another shape, so the
/// page keeps its own order; never a reason for Home not to read.
struct NeedsYouOrderRead: Decodable, Equatable, Sendable {
    let refs: [NeedsYouRef]?

    private struct Lenient: Decodable {
        let ref: NeedsYouRef?
        init(from decoder: Decoder) throws {
            guard let r = try? NeedsYouRef(from: decoder) else { ref = nil; return }
            let list = r.list.trimmingCharacters(in: .whitespaces), id = r.id.trimmingCharacters(in: .whitespaces)
            ref = list.isEmpty || id.isEmpty ? nil : NeedsYouRef(list: list, id: id)
        }
    }

    init(from decoder: Decoder) throws {
        guard let all = try? [Lenient](from: decoder) else { refs = nil; return }
        var seen = Set<NeedsYouRef>()
        refs = all.compactMap(\.ref).filter { seen.insert($0).inserted }
    }
}

/// Needs you's one order, as tafs cloud makes it for every app (docs/api.md): the page draws its cards in that order and sorts
/// nothing itself; with none from Home, the page keeps its own order, as before (as the Mac's and Windows' `NeedsYouOrder`).
enum NeedsYouOrder {
    /// KIFF's held calls, as the order names them.
    static let kiffHeld = "kiff_held"

    /// The page's cards in Home's order: first what the order never names and is KIFF's newest ("Did this happen?", a held call
    /// KIFF lists before the order names it), then each part the order names, in its place (a card standing for several parts at
    /// its first), then what the page draws that the order doesn't name, in the page's own order. With no order, the page's own.
    /// Nothing drawn is dropped, and nothing is drawn twice.
    static func arrange<T>(_ order: [NeedsYouRef]?, _ drawn: [(refs: [NeedsYouRef], newest: Bool, item: T)]) -> [T] {
        guard let order else { return drawn.map(\.item) }
        var place: [NeedsYouRef: Int] = [:]
        for (i, r) in order.enumerated() where place[r] == nil { place[r] = i }
        func at(_ d: (refs: [NeedsYouRef], newest: Bool, item: T)) -> Int? { d.refs.compactMap { place[$0] }.min() }
        let first = drawn.filter { at($0) == nil && $0.newest }
        let placed = drawn.enumerated().compactMap { i, d in at(d).map { (at: $0, i: i, item: d.item) } }
            .sorted { ($0.at, $0.i) < ($1.at, $1.i) }.map(\.item)
        let rest = drawn.filter { at($0) == nil && !$0.newest }
        return first.map(\.item) + placed + rest.map(\.item)
    }
}
