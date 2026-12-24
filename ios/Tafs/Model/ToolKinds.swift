import Foundation

/// What a taf may do, by kind (design/coach-tool-kinds.md §2, §3): each tool of a drafted Card, grouped by the kind it signs,
/// marked known (KIFF's floor is the tool's class: a reviewed row, the app's mark, money, access) or guessed (KIFF may let the
/// person lower it one step), with the kinds the person may pick: KIFF's own `kind_choices`, as served. Never worked out from
/// names or the floor here: KIFF serves the class, the floor and the choices, and checks them again at issue and on every call.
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
    /// Only where the kind on offer is above a read: a Card that already signs it a read has nothing more to say.
    var mayBeSaidToRead: Bool { readFloor && (picked ? toolClass : kind) > .read }
    var saidReads: Bool { picked && kind == .read }
    /// The kinds the person may pick for it, least strict first: from the floor up, never into money unless it is money.
    let choices: [ToolKind]
    /// Whether `kind` is the person's pick on this approval, not the Card's own (memberwise: after `choices`).
    var picked: Bool = false
    /// What KIFF does with the grant's calls on its Card, as KIFF serves it (`gate`); `.missing` when it serves none.
    var gate: Gate = .missing
    /// KIFF's own words for the values an opening holds for (`gate_when`), drawn as served; nil when it holds for every call.
    var gateWhen: String? = nil
    /// Only the calls that may hand out access get `gate` (`gate_why: access`); the tool's other calls get `gateElse`.
    var access = false
    /// What the tool's other calls get when `access` (`gate_else`); nil otherwise, or when every call can hand out access.
    var gateElse: Gate? = nil
    /// The only count of all calls that `.limits` rests on is KIFF's daily safety limit (`gate_limit: guard`), not the owner's.
    var guardLimit = false
    /// KIFF's own mark that the Card signs this tool a read the person said and counts it (`gate_from: person_read` beside a
    /// `limits` gate for every call): drawn "you said it only reads", with no why and nothing to pick. Read from that mark
    /// alone, never from the kind.
    var markedRead = false
    /// The kind KIFF drafted (the Card's own, never the person's pick): KIFF's served gate describes this one, so its rule
    /// is read from it, as Android's. Nil reads `kind`.
    var drafted: ToolKind? = nil
    /// The draft's own served gate, before any pick's preview: a pick said to only read is asked about from it (why it
    /// asks), as the Mac's. Nil reads `gate`.
    var draftGate: Gate? = nil
    var id: String { action }

    /// Whether the row is headed by the tool's ordinary calls: an access gate KIFF says asks or is closed, with what the other
    /// calls get (`gate_else`). An access gate KIFF can't say yet heads the row itself, "not known", as the table has it.
    var headedByOthers: Bool { access && gateElse != nil && (gate == .asks || gate == .closed) }
    /// The gate the row is headed by: the ordinary calls' where `headedByOthers`, the access ask or refusal being the one
    /// line under it (`ToolKinds.accessLines`); else its own.
    var headGate: Gate { headedByOthers ? gateElse ?? gate : gate }
    /// The kind a rule of `headGate` is said for: a tool's other calls that KIFF lets through as they come (`gate_else: none`)
    /// are only ever a read or a plain change, whatever the tool's class (kiff/cloud card_gate.go), so they read as one.
    func headKind(_ base: ToolKind) -> ToolKind {
        headedByOthers && gateElse == ToolKindRow.Gate.none && base > .write ? .write : base
    }

    /// What KIFF does with the grant's calls, served by KIFF (kiff/cloud handlers/card_gate.go) and never worked out here: none
    /// for a read or a change, closed where the Card doesn't open the call's class, asks, limits within a count of all the
    /// Card's calls, open for an opened delete nothing counts, and unknown while KIFF can't yet say whether a call hands out
    /// access. `.missing` is a grant KIFF served no gate for (or one of a value this app doesn't know): drawn as not known,
    /// never a softer line.
    enum Gate: String, CaseIterable, Hashable {
        case none, asks, limits, open, closed, unknown, missing
        static func of(_ wire: String?) -> Gate { wire.flatMap { $0 == "missing" ? nil : Gate(rawValue: $0) } ?? .missing }
    }

    /// A `read` floor above its class: "It only reads" may be said there.
    var readFloor: Bool { choices.first == .read && toolClass > .read }

    /// KIFF served no gate, can't say yet whether a call hands out access, or served `none` on a kind that isn't a read or a
    /// change: the row reads "not known" and says why.
    var gateNotKnown: Bool {
        let k = drafted ?? kind
        return gate == .unknown || gate == .missing || (gate == .none && k != .read && k != .write)
    }
}

enum ToolKinds {
    /// Every grant KIFF shows a class for, in the drafted Cards' order. A grant with no class (KIFF can't read the tables, or
    /// a Card of before this) isn't drawn here: its calls are gated on KIFF's floor all the same.
    /// `picks`: the kinds the person picked on this approval, by action, each kept only where it's one of the row's choices.
    /// `preview`: KIFF's preview of the draft with the person's picks (`AppModel.kindPreviews`), once read. Each row's gate is
    /// then the preview's grant for its action, so the rows say what the lines above them say; its kind, floor, offer and
    /// KIFF's said-reads mark stay the draft's, since a preview marks a pick before it's signed. Nil, or an action it doesn't
    /// carry, reads the draft's.
    static func rows(_ cards: [KIFFClient.DraftCard], picks: [String: ToolKind] = [:],
                     preview: [KIFFClient.DraftCard]? = nil) -> [ToolKindRow] {
        var previewed: [String: KIFFClient.DraftCard.Grant] = [:]
        for card in preview ?? [] { for g in card.grants ?? [] where previewed[g.action] == nil { previewed[g.action] = g } }
        var seen = Set<String>()
        var rows: [ToolKindRow] = []
        for card in cards {
            for g in card.grants ?? [] {
                guard let cls = g.toolClass.flatMap(ToolKind.init(rawValue:)), seen.insert(g.action).inserted else { continue }
                let floor = g.kindFloor.flatMap(ToolKind.init(rawValue:)) ?? cls
                // A signed kind below KIFF's floor is one KIFF refuses: drawn at the class instead.
                let signed = g.kind.flatMap(ToolKind.init(rawValue:)).flatMap { $0 >= floor ? $0 : nil } ?? cls
                let title = (g.title?.isEmpty == false ? g.title : nil) ?? g.action
                // "Not known" is KIFF's own word (`kind_unknown`), on any floor: a `read` floor where the app marks it
                // read-only and the Card counts its calls, its class elsewhere. Never inferred from the floor.
                let sureness: ToolKindRow.Sureness = g.kindKnown ? .known
                    : (g.kindUnknown ? .unknown : (floor < cls ? .guessed : .unmarked))
                let these = choices(served: g.kindChoices)
                let pick = picks[g.action].flatMap { these.contains($0) ? $0 : nil }
                // The gate the sheet draws: the picks' preview's, once read, else the draft's.
                let served = previewed[g.action] ?? g
                let access = served.gateWhy == "access"
                rows.append(ToolKindRow(action: g.action, title: title, kind: pick ?? signed, toolClass: cls, sureness: sureness,
                                        choices: these, picked: pick != nil, gate: gate(served), gateWhen: served.gateWhen,
                                        access: access,
                                        // No gate_else with an access gate: every call of the tool can give someone access.
                                        gateElse: access ? served.gateElse.map { ToolKindRow.Gate.of($0) } : nil,
                                        guardLimit: served.gateLimit == "guard",
                                        markedRead: markedRead(g), drafted: signed, draftGate: gate(g)))
            }
        }
        return rows
    }

    /// KIFF's "you said it only reads" mark, from the draft as served: `gate_from: person_read` beside a `limits` gate for
    /// every call (no access gate).
    static func markedRead(_ g: KIFFClient.DraftCard.Grant) -> Bool {
        g.gateFrom == "person_read" && gate(g) == .limits && g.gateWhy != "access"
    }

    /// A grant's served gate as drawn: a `gate_why` this app doesn't know (anything but `access`) is "not known", as Android.
    static func gate(_ g: KIFFClient.DraftCard.Grant) -> ToolKindRow.Gate {
        g.gateWhy == nil || g.gateWhy == "access" ? ToolKindRow.Gate.of(g.gate) : .missing
    }

    /// The kinds the person may pick: KIFF's own `kind_choices` for the grant, in its order. Never worked out here (the old
    /// ladder offered `write` on a `read` floor, which KIFF won't issue). None served, or a list with a kind this app doesn't
    /// know, is no choice, as Android's: the row shows its kind, and nothing is offered to change it.
    static func choices(served: [String]?) -> [ToolKind] {
        let kinds = (served ?? []).compactMap(ToolKind.init(rawValue:))
        return kinds.count == served?.count ? kinds : []
    }

    /// How many tools here KIFF doesn't know, for the section's count (`may_do.kind.unknown_count`).
    static func unknownCount(_ rows: [ToolKindRow]) -> Int { rows.filter { $0.sureness == .unknown }.count }

    /// The rows by kind, in the screen's order (reads first, money last), and within a kind by what KIFF serves for their
    /// calls (its gate, the values it holds for, and for an access gate what the other calls get), so one heading never holds
    /// two rules: a refund that asks and a lookup that's closed are two headings. A row the person said only reads stays under
    /// its class, marked so: a read they say isn't "always allowed", so it's never filed under Reads.
    static func groups(_ rows: [ToolKindRow]) -> [(kind: ToolKind, rows: [ToolKindRow])] {
        ToolKind.allCases.flatMap { kind -> [(kind: ToolKind, rows: [ToolKindRow])] in
            ToolKindRow.Gate.allCases.flatMap { gate -> [(kind: ToolKind, rows: [ToolKindRow])] in
                // A read the person said, picked here or marked by KIFF, stays under its class, never under Reads.
                // Headed by what the tool's ordinary calls get, where KIFF says (`headGate`, `headKind`).
                let these = rows.filter { $0.headKind($0.picked || $0.markedRead ? $0.toolClass : $0.kind) == kind && $0.headGate == gate }
                var order: [String] = []
                var byRule: [String: [ToolKindRow]] = [:]
                for row in these {
                    // An access row keeps what its access calls get (`gate`) in the key: two tools headed alike by their ordinary
                    // calls, one whose access calls ask and one whose are refused, are two headings, each with its own line.
                    let key = [row.gateWhen ?? "", row.access ? "access:\(row.gate.rawValue)" : "", row.gateElse?.rawValue ?? "", row.guardLimit ? "guard" : ""]
                        .joined(separator: "\u{1F}")
                    if byRule[key] == nil { order.append(key) }
                    byRule[key, default: []].append(row)
                }
                return order.map { (kind, byRule[$0] ?? []) }
            }
        }
    }

    /// How a row's calls run, from the gate KIFF serves for them, never from the kind alone: a money lookup its Card doesn't
    /// open is closed, never "asks you every time". With `gate_when`, the rule holds only for the values KIFF names in its own
    /// words, and every other call is closed. A gate KIFF didn't serve, or can't say yet, reads "not known".
    static func rule(_ row: ToolKindRow) -> String {
        let rule = ruleOf(row.headGate, kind: row.headKind(row.drafted ?? row.kind), guardLimit: row.guardLimit)
        return row.gateWhen.map { Words.MayDo.Kind.ruleWhen(rule: rule, when: $0) } ?? rule
    }

    /// One gate's rule, for the row's own gate or for what its tool's other calls get.
    static func ruleOf(_ gate: ToolKindRow.Gate, kind: ToolKind, guardLimit: Bool) -> String {
        switch gate {
        case .none:
            switch kind {
            case .read: return Words.MayDo.Kind.readRule
            case .write: return Words.MayDo.Kind.changeRule
            default: return Words.MayDo.Kind.unknown
            }
        case .closed: return Words.MayDo.Kind.closed
        case .asks: return kind == .money ? Words.MayDo.Kind.asksAlways : Words.MayDo.Kind.asksEach
        case .limits: return guardLimit ? Words.MayDo.Kind.openedGuardLimit : Words.MayDo.Kind.openedLimits
        case .open: return Words.MayDo.Kind.openedNoLimit
        case .unknown, .missing: return Words.MayDo.Kind.unknown
        }
    }

    /// For an access gate, the lines under the row: where it's headed by the tool's ordinary calls (`headedByOthers`), the
    /// one line that the calls that can give someone access ask, or are closed; where every call can, that alone; where KIFF
    /// can't say yet what the access calls get, what the other calls get.
    static func accessLines(_ row: ToolKindRow) -> [String] {
        guard row.access else { return [] }
        // Only a gate KIFF says asks or is closed names what the access calls do; one it can't say yet names nothing.
        let first: [String] = row.gate == .asks ? [Words.MayDo.Kind.accessAsks] : row.gate == .closed ? [Words.MayDo.Kind.accessClosed] : []
        guard let other = row.gateElse else { return first.isEmpty ? [] : [Words.MayDo.Kind.accessEvery] }
        // Headed by the ordinary calls: the access line alone. Not (a gate KIFF can't say yet): what the others get, under it.
        return row.headedByOthers ? first
            : first + [Words.MayDo.Kind.accessElse(rule: ruleOf(other, kind: row.drafted ?? row.kind, guardLimit: row.guardLimit))]
    }

    /// Why a tool runs as its gate says, under a row KIFF doesn't know or whose gate isn't known: asks says it asks each time,
    /// closed that KIFF refuses it, unknown that KIFF can't yet say whether a call hands out access, and no gate served that it
    /// isn't known. A Card that counts it (limits, open) needs no why line.
    static func unknownWhy(_ row: ToolKindRow, app: String) -> String? {
        // A pick said to only read is asked about from the draft's gate: the preview's `limits` for it says nothing of why.
        // The gate the row is headed by: for one headed by its ordinary calls, theirs, never the access calls' (`headGate`).
        switch row.saidReads ? row.draftGate ?? row.headGate : row.headGate {
        case .asks: return row.mayBeSaidToRead ? Words.MayDo.Kind.unknownWhy(app: app) : Words.MayDo.Kind.unknownWhyWrite
        case .closed: return Words.MayDo.Kind.unknownWhyClosedWrite
        case .unknown: return Words.MayDo.Kind.unknownWhyHandsOut
        case .missing: return Words.MayDo.Kind.unknownWhyGateMissing
        case .none: return row.gateNotKnown ? Words.MayDo.Kind.unknownWhyGateMissing : nil
        case .limits, .open: return nil
        }
    }
}
