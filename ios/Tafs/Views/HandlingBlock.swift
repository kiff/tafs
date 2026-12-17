import SwiftUI

/// The taf's running list above its chat (docs/chat.md › What I'm handling), drawn only when tafs cloud serves it: a
/// heading, each row's state as served and what names it in the account's own words, its time, and how many more. A row
/// opens nothing here. As the Mac's `HandlingBlock`.
struct HandlingBlock: View {
    let handling: TafsCloud.Handling

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(Words.Chat.Handling.title).scaledFont(13, weight: .semibold, relativeTo: .subheadline)
                .foregroundColor(Theme.ink).accessibilityAddTraits(.isHeader)
            ForEach(handling.rows) { row in Line(row: row).accessibilityIdentifier("handling.row") }
            if handling.more > 0 {
                Text(Words.Chat.Handling.more(count: handling.more)).scaledFont(12, relativeTo: .caption)
                    .foregroundColor(Theme.dim).accessibilityIdentifier("handling.more")
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 10).fill(Theme.ink.opacity(0.04)))
    }

    /// One row, as the chat's block and the full page draw it: its state as served, what names it, and its time.
    struct Line: View {
        let row: TafsCloud.Handling.Row
        var body: some View { HandlingBlock.line(row) }
    }

    fileprivate static func line(_ row: TafsCloud.Handling.Row) -> some View {
        HStack(spacing: 8) {
            Text(verbatim: row.line).scaledFont(11, weight: .semibold, relativeTo: .caption2).foregroundColor(Self.tone(row.state))
                .padding(.horizontal, 7).padding(.vertical, 2)
                .background(Capsule().fill(Self.tone(row.state).opacity(0.12)))
            if let name = Self.name(row) {
                Text(verbatim: name).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.ink).lineLimit(1)
            }
            Spacer(minLength: 0)
            if let since = row.since {
                Text(verbatim: ChatTime.time(since, zone: AccountTime.zone)).monospacedDigit().scaledFont(11, relativeTo: .caption2)
                    .foregroundColor(Theme.dim)
            }
        }
    }

    /// What names a row, only in the account's own words: a case's door, or a run's plain word. A schedule has no name
    /// that is words in every language, so `chat.handling.run_scheduled` waits for one. A case with no door draws its line.
    static func name(_ row: TafsCloud.Handling.Row) -> String? {
        switch row.kind {
        case .caseItem: return row.door.map { Words.Chat.Handling.caseFrom(door: $0) }
        case .run: return Words.Chat.Handling.run
        }
    }

    static func tone(_ state: TafsCloud.Handling.State) -> Color {
        switch state {
        case .waitingOnYou: return Theme.no
        case .working: return Theme.ok
        case .waitingOnThem, .other: return Theme.dim
        }
    }
}
