import SwiftUI

/// "What this taf may do", by kind (design/coach-tool-kinds.md §2): reads, changes, can't be undone, deletes and money, each
/// with how it runs. A tool is marked ? guessed where KIFF's floor is below its class, and ✓ known only where KIFF says review
/// covers it (`kind_known`); others are unmarked. A tap on a mark says why, in KIFF's terms. Hands-out tools aren't drawn
/// apart yet: KIFF serves no mark for them on a drafted grant, so they sit under their class. Nothing here changes
/// the Card: a kind is changed only on the sheet that signs it (the signing half, after the route is settled).
struct ToolKindsSection: View {
    let rows: [ToolKindRow]
    /// The app the Card is for, for "Checked by KIFF for {app}".
    let app: String
    @State private var explained: String?

    var body: some View {
        if !rows.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                Eyebrow(text: Words.Taf.App.whatItMayDo)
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
                                    case .unmarked:
                                        EmptyView()
                                    }
                                }
                            }
                            .buttonStyle(.plain)
                            .disabled(row.sureness == .unmarked)
                            .accessibilityIdentifier("kinds.row.\(row.action)")
                            if explained == row.action, row.sureness != .unmarked {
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
