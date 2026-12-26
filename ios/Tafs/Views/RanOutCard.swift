import SwiftUI

/// A question that ran out, in Needs you (docs/api.md "A question that ran out"; the owner's drawing of 23 December): what the
/// question showed (its call, its taf, KIFF's amount and what the taf said it was for, drawn as the taf's), when it was asked and
/// when it ran out, and under it the app's own line that nothing was paid or done; never as something about to happen. Do it now
/// starts the taf on that one piece of work in a chat of its own, and approves nothing; Leave it sets it aside.
struct RanOutCard: View {
    @EnvironmentObject private var model: AppModel
    let item: RanOut
    @State private var busy = false

    var body: some View {
        Panel(stroke: Theme.line) {
            Eyebrow(text: Words.NeedsYou.RanOut.label)
            // As the drawing has it: the amount with the title, what the taf said, then what didn't happen, and the two times
            // last, under a line.
            Text(KIFFMapping.visible(item.amount.map { item.title + " · " + $0 } ?? item.title))
                .scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
            Text(KIFFMapping.visible(item.taf.name)).scaledFont(13, weight: .semibold).foregroundColor(Theme.soft)
            if let about = item.about {
                // The taf's own words of what it was for, as the question showed them.
                Text(KIFFMapping.visible(about)).scaledFont(14).foregroundColor(Theme.soft).italic()
                    .fixedSize(horizontal: false, vertical: true)
            }
            Text(item.nothing == .paid ? Words.NeedsYou.RanOut.nothingPaid : Words.NeedsYou.RanOut.nothingDone)
                .scaledFont(14).foregroundColor(Theme.ink)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 12).padding(.vertical, 9)
                .background(RoundedRectangle(cornerRadius: 8, style: .continuous).fill(Theme.raised))
            Divider()
            Text(Words.NeedsYou.RanOut.asked(time: Self.time(item.asked)) + " · " + Words.NeedsYou.RanOut.ranOut(time: Self.time(item.ranOut)))
                .scaledFont(12).foregroundColor(Theme.dim)
                .fixedSize(horizontal: false, vertical: true)
            if let error = model.ranOutErrors[item.id] {
                Text(error).scaledFont(13).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
            }
            HStack(spacing: 10) {
                Button(Words.NeedsYou.RanOut.doItNow) { press { await model.ranOutDoItNow(item) } }
                    .buttonStyle(PrimaryButtonStyle())
                    .accessibilityIdentifier("needs-you.ran-out.do-it-now." + item.id)
                Button(Words.NeedsYou.RanOut.leaveIt) { press { await model.ranOutLeave(item) } }
                    .buttonStyle(OutlineButtonStyle())
                    .accessibilityIdentifier("needs-you.ran-out.leave-it." + item.id)
            }
            .disabled(busy)
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("needs-you.ran-out")
    }

    /// One press at a time: both buttons wait while it goes.
    private func press(_ act: @escaping () async -> Void) {
        busy = true
        Task { await act(); busy = false }
    }

    /// The day and hour, short, in the app's language.
    static func time(_ date: Date) -> String {
        let f = DateFormatter()
        f.locale = Words.locale
        f.dateStyle = .medium
        f.timeStyle = .short
        return f.string(from: date)
    }
}
