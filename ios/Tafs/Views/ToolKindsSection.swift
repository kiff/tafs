import SwiftUI

/// "What this taf may do", by kind (design/coach-tool-kinds.md §2): reads, changes, can't be undone, deletes and money, each
/// with how it runs. A tool is marked ? guessed where KIFF's floor is below its class, and ✓ known only where KIFF says review
/// covers it (`kind_known`); others are unmarked. A tap on a mark says why, in KIFF's terms. Hands-out tools aren't drawn
/// apart yet: KIFF serves no mark for them on a drafted grant, so they sit under their class. A tool KIFF doesn't know
/// whose app marks it read-only is "not known": its tap offers "It only reads", which says what that means before the pick
/// is kept (`picks`). The pick is signed only with the Card, in the one approval, as KIFF's preview shows it (`AppModel.kindsToSign`).
struct ToolKindsSection: View {
    let rows: [ToolKindRow]
    /// The app the Card is for, for "Checked by KIFF for {app}".
    let app: String
    /// The kinds the person picked here, by action: the approval's own, so the Card it signs carries them.
    @Binding var picks: [String: ToolKind]
    @State private var explained: String?
    /// The tool whose "It only reads" is being said: its line shows before the pick is kept.
    @State private var saying: String?

    var body: some View {
        if !rows.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                Eyebrow(text: Words.Taf.App.whatItMayDo)
                let unknown = ToolKinds.unknownCount(rows)
                if unknown > 0 {
                    Text("? " + Words.MayDo.Kind.unknownCount(count: unknown)).scaledFont(12, relativeTo: .caption)
                        .foregroundColor(Theme.amberText).accessibilityIdentifier("kinds.unknown-count")
                }
                ForEach(ToolKinds.groups(rows), id: \.kind) { group in
                    VStack(alignment: .leading, spacing: 4) {
                        (Text(Self.name(group.kind)).font(.system(size: 13, weight: .semibold))
                            + Text(verbatim: " · ") + Text(Self.rule(group.kind)))
                            .scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.ink)
                        ForEach(group.rows) { row in
                            Button { explained = explained == row.action ? nil : row.action } label: {
                                HStack {
                                    Text(row.title).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.ink)
                                    Spacer()
                                    switch row.sureness {
                                    case .known:
                                        Text("✓ " + Words.MayDo.Kind.known).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.ok)
                                    case .guessed:
                                        Text("? " + Words.MayDo.Kind.guessed).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.amber)
                                    case .unknown where row.saidReads:
                                        // No ✓: that's KIFF's "checked" mark, and here it's the person's word, not KIFF's.
                                        Text(Words.MayDo.Kind.youSaidReads).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.ink)
                                    case .unknown:
                                        Text("? " + Words.MayDo.Kind.unknown).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.amberText)
                                    case .unmarked:
                                        EmptyView()
                                    }
                                }
                            }
                            .buttonStyle(.plain)
                            .disabled(row.sureness == .unmarked)
                            .accessibilityIdentifier("kinds.row.\(row.action)")
                            if explained == row.action, row.sureness == .unknown {
                                unknownWhy(row)
                            } else if explained == row.action, row.sureness != .unmarked {
                                Text(row.sureness == .known ? Words.MayDo.Kind.knownWhy(app: app) : Words.MayDo.Kind.guessedWhy)
                                    .scaledFont(12, relativeTo: .caption).foregroundColor(Theme.soft)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                        }
                    }
                }
            }
            .padding(.top, 6)
            .accessibilityIdentifier("approval.kinds")
        }
    }

    /// A tool KIFF doesn't know: why it asks each time, and, on its `read` floor, "It only reads". Picked, its line says
    /// what that means (runs without asking within the Card's limits, an amount still asks, a changed Card asks again),
    /// and only its OK keeps the pick. Said, Cancel takes it back.
    @ViewBuilder private func unknownWhy(_ row: ToolKindRow) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(row.mayBeSaidToRead ? Words.MayDo.Kind.unknownWhy(app: app) : Words.MayDo.Kind.unknownWhyWrite)
                .scaledFont(12, relativeTo: .caption).foregroundColor(Theme.soft)
                .fixedSize(horizontal: false, vertical: true)
            if row.saidReads {
                Button(Words.Common.cancel) { picks[row.action] = nil }
                    .scaledFont(12, weight: .semibold, relativeTo: .caption)
                    .accessibilityIdentifier("kinds.unsay.\(row.action)")
            } else if saying == row.action {
                Text(Words.MayDo.Kind.youSayReads(tool: row.title)).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("kinds.you-say-reads")
                HStack(spacing: 16) {
                    Button(Words.Common.ok) { picks[row.action] = .read; saying = nil }
                        .accessibilityIdentifier("kinds.say-ok.\(row.action)")
                    Button(Words.Common.cancel) { saying = nil }
                }
                .scaledFont(12, weight: .semibold, relativeTo: .caption)
            } else if row.mayBeSaidToRead {
                Button(Words.MayDo.Kind.sayReads) { saying = row.action }
                    .scaledFont(12, weight: .semibold, relativeTo: .caption)
                    .accessibilityIdentifier("kinds.say-reads.\(row.action)")
            }
        }
        .buttonStyle(.borderless)
    }

    static func name(_ kind: ToolKind) -> String {
        switch kind {
        case .read: return Words.MayDo.Kind.read
        case .write: return Words.MayDo.Kind.change
        case .irreversible: return Words.MayDo.Kind.irreversible
        case .delete: return Words.MayDo.Kind.delete
        case .money: return Words.MayDo.Category.money
        }
    }

    /// How a kind runs, as the Card's rules have it: reads always allowed, a change on its own for this job, can't be
    /// undone asks each time, deletes closed, money asks every time.
    static func rule(_ kind: ToolKind) -> String {
        switch kind {
        case .read: return Words.MayDo.Kind.readRule
        case .write: return Words.MayDo.Kind.changeRule
        case .irreversible: return Words.MayDo.Kind.asksEach
        case .delete: return Words.MayDo.Kind.closed
        case .money: return Words.MayDo.Kind.asksAlways
        }
    }
}
