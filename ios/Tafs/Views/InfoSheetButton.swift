import SwiftUI

/// A switch's ⓘ, opening its sheet in tafs cloud's words (`TafsCloud.SwitchSheet`): the title, then each section's heading
/// and text, in order. Drawn only with a whole sheet, so a language tafs cloud has no words for shows no ⓘ, never the app's
/// own. Opening it only reads: it changes nothing, so a drive may open it.
struct InfoSheetButton: View {
    let sheet: TafsCloud.SwitchSheet
    @State private var open = false

    var body: some View {
        Button { open = true } label: {
            Image(systemName: "info.circle").scaledFont(17).foregroundColor(Theme.dim)
                .frame(minWidth: 44, minHeight: 44)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(verbatim: sheet.title))
        .sheet(isPresented: $open) { InfoSheetContent(sheet: sheet, done: { open = false }) }
    }
}

/// The sheet itself, its words as tafs cloud sent them, with Done.
struct InfoSheetContent: View {
    let sheet: TafsCloud.SwitchSheet
    let done: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Spacer()
                Button(Words.Common.done, action: done).scaledFont(16, weight: .semibold)
            }
            .padding(16)
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text(verbatim: sheet.title).scaledFont(20, weight: .semibold).foregroundColor(Theme.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    ForEach(Array(sheet.sections.enumerated()), id: \.offset) { _, section in
                        VStack(alignment: .leading, spacing: 4) {
                            Text(verbatim: section.heading).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                            Text(verbatim: section.text).scaledFont(15).foregroundColor(Theme.soft)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 24)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .background(Theme.background)
    }
}
