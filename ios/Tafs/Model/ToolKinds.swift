import Foundation

/// What a taf may do, by kind (design/coach-tool-kinds.md §2, §3): each tool of a drafted Card, grouped by the kind it signs,
/// marked known (KIFF's floor is the tool's class: a reviewed row, the app's mark, money, access) or guessed (KIFF may let the
/// person lower it one step), with the kinds the person may pick, from KIFF's `kind_floor` up. Never worked out from names
/// here: KIFF serves the class and the floor, and checks them again at issue and on every call.
enum ToolKind: String, CaseIterable, Comparable {
    case read, write, irreversible, delete, money

    /// As KIFF ranks them (kiff/cloud mandate/kind.go).
    var rank: Int { ToolKind.allCases.firstIndex(of: self) ?? 0 }
    static func < (a: ToolKind, b: ToolKind) -> Bool { a.rank < b.rank }
}

struct ToolKindRow: Equatable, Identifiable {
    let action: String
    let title: String
    /// The kind the Card signs: the grant's own, else the tool's class.
    let kind: ToolKind
    let toolClass: ToolKind
    /// How sure KIFF is of the kind: known only when KIFF says review covers the tool (`kind_known`), guessed when its floor
    /// is below its class (KIFF guessed from the name and lets the person lower it a step), else unmarked: a floor at the
    /// class alone doesn't say anything was reviewed (a name-guessed write, a tool held as unknown).
    let sureness: Sureness
    /// `unknown`: a tool KIFF doesn't know, held at its class because unknown is closed, whose app marks it read-only, so
    /// KIFF serves a `read` floor and the person may say it only reads (`may_do.kind.unknown`, docs/ios-app.md).
    enum Sureness: Equatable { case known, guessed, unmarked, unknown }
    /// The person said it only reads, on this approval: the kind this Card would sign, kept until it's signed or the draft
    /// changes. It's signed with the Card's confirm, with KIFF's preview of it (`AppModel.kindsToSign`).
    /// A `read` floor above its class: "It only reads" may be said. Off it, KIFF only asks each time.
    var mayBeSaidToRead: Bool { choices.contains(.read) && toolClass > .read }
    var saidReads: Bool { picked && kind == .read }
    /// The kinds the person may pick for it, least strict first: from the floor up, never into money unless it is money.
    let choices: [ToolKind]
    /// Whether `kind` is the person's pick on this approval, not the Card's own (memberwise: after `choices`).
    var picked: Bool = false
    var id: String { action }
}

enum ToolKinds {
    /// Every grant KIFF shows a class for, in the drafted Cards' order. A grant with no class (KIFF can't read the tables, or
    /// a Card of before this) isn't drawn here: its calls are gated on KIFF's floor all the same.
    /// `picks`: the kinds the person picked on this approval, by action, each kept only where it's one of the row's choices.
    static func rows(_ cards: [KIFFClient.DraftCard], picks: [String: ToolKind] = [:]) -> [ToolKindRow] {
        var seen = Set<String>()
        var rows: [ToolKindRow] = []
        for card in cards {
            for g in card.grants ?? [] {
                guard let cls = g.toolClass.flatMap(ToolKind.init(rawValue:)), seen.insert(g.action).inserted else { continue }
                let signed = g.kind.flatMap(ToolKind.init(rawValue:)) ?? cls
                let floor = g.kindFloor.flatMap(ToolKind.init(rawValue:)) ?? cls
                let title = (g.title?.isEmpty == false ? g.title : nil) ?? g.action
                // "Not known" is KIFF's own word (`kind_unknown`), on any floor: a `read` floor where the app marks it
                // read-only and the Card counts its calls, its class elsewhere. Never inferred from the floor.
                let sureness: ToolKindRow.Sureness = g.kindKnown ? .known
                    : (g.kindUnknown ? .unknown : (floor < cls ? .guessed : .unmarked))
                let these = choices(floor: floor, toolClass: cls)
                let pick = picks[g.action].flatMap { these.contains($0) ? $0 : nil }
                rows.append(ToolKindRow(action: g.action, title: title, kind: pick ?? signed, toolClass: cls, sureness: sureness,
                                        choices: these, picked: pick != nil))
            }
        }
        return rows
    }

    /// From the floor up to delete; money stays money. On a `read` floor above a read class, `read` or the class and
    /// stricter, never `write`: KIFF refuses a change there (`kindBelowFloor`).
    static func choices(floor: ToolKind, toolClass: ToolKind) -> [ToolKind] {
        if toolClass == .money || floor == .money { return [.money] }
        if floor == .read, toolClass > .read { return [.read] + ToolKind.allCases.filter { $0 >= toolClass && $0 <= .delete } }
        return ToolKind.allCases.filter { $0 >= floor && $0 <= .delete }
    }

    /// How many tools here KIFF doesn't know, for the section's count (`may_do.kind.unknown_count`).
    static func unknownCount(_ rows: [ToolKindRow]) -> Int { rows.filter { $0.sureness == .unknown }.count }

    /// The rows by kind, in the screen's order (reads first, money last), each kind once, only those with rows. A row the
    /// person said only reads stays under its class, marked so: a read they say isn't "always allowed" (it runs on its own
    /// only within the Card's count, and an amount still asks), so it's never filed under Reads.
    static func groups(_ rows: [ToolKindRow]) -> [(kind: ToolKind, rows: [ToolKindRow])] {
        ToolKind.allCases.compactMap { kind in
            let these = rows.filter { ($0.picked ? $0.toolClass : $0.kind) == kind }
            return these.isEmpty ? nil : (kind, these)
        }
    }
}
