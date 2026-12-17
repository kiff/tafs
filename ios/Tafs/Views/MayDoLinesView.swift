import SwiftUI

/// What a taf may do for this job, as KIFF serves it on the draft (`lines`, design/card-lines.md): the four groups in
/// order, each only when it has a line, each line in KIFF's words with its category's name. Drawn by its frames,
/// design/card-lines-apple-mockup. Every word is KIFF's or the shared words: nothing here is the app's own.
struct MayDoLinesView: View {
    let lines: KIFFClient.AgentDraft.MayDoLines

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(Words.MayDo.heading).scaledFont(17, weight: .semibold, relativeTo: .headline).foregroundColor(Theme.ink)
                .accessibilityAddTraits(.isHeader)
            ForEach(lines.groups, id: \.0) { group, ls in
                HStack(spacing: 6) {
                    Circle().fill(Self.color(group)).frame(width: 7, height: 7)
                    Text(Self.title(group).uppercased()).scaledFont(11, weight: .semibold, relativeTo: .caption2)
                        .foregroundColor(Self.color(group))
                }
                .padding(.top, 8)
                .accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
                ForEach(Array(ls.enumerated()), id: \.offset) { _, line in
                    VStack(alignment: .leading, spacing: 5) {
                        Text(line.words).scaledFont(14, relativeTo: .subheadline).foregroundColor(Theme.ink)
                            .fixedSize(horizontal: false, vertical: true)
                        if let name = Self.categoryName(line.category) {
                            Text(name).scaledFont(11, relativeTo: .caption2).foregroundColor(Theme.soft)
                                .padding(.horizontal, 7).padding(.vertical, 2)
                                .background(Capsule().fill(Theme.raised))
                        }
                    }
                    .padding(.horizontal, 12).padding(.vertical, 9)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(Theme.panel))
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("may-do.\(group.rawValue).\(line.category)")
                }
            }
            // Right above Approve: the approval is the agreement (a condition of tafs#3559's words review).
            Text(Words.MayDo.oneApproval).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.soft)
                .fixedSize(horizontal: false, vertical: true).padding(.top, 10)
                .accessibilityIdentifier("may-do.one-approval")
        }
    }

    static func title(_ g: KIFFClient.AgentDraft.MayDoLines.Group) -> String {
        switch g {
        case .goesAhead: return Words.MayDo.goesAhead
        case .asksFirst: return Words.MayDo.asksFirst
        case .handsToYou: return Words.MayDo.handsToYou
        case .cant: return Words.MayDo.cant
        }
    }

    static func color(_ g: KIFFClient.AgentDraft.MayDoLines.Group) -> Color {
        switch g {
        case .goesAhead: return Theme.ok
        case .asksFirst: return Theme.amberText
        case .handsToYou: return Theme.blue
        case .cant: return Theme.no
        }
    }

    /// A category's name by KIFF's id (`card.category.<id>`), with no mapping; an id KIFF adds later has no chip.
    static func categoryName(_ id: String) -> String? {
        switch id {
        case "read": return Words.Card.Category.read
        case "search": return Words.Card.Category.search
        case "change": return Words.Card.Category.change
        case "send": return Words.Card.Category.send
        case "identity": return Words.Card.Category.identity
        case "data_out": return Words.Card.Category.dataOut
        case "money": return Words.Card.Category.money
        case "closed": return Words.Card.Category.closed
        case "unclear": return Words.Card.Category.unclear
        default: return nil
        }
    }
}
