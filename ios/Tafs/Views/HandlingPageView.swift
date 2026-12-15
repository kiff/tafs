import SwiftUI

/// The running list's one line in the chat (docs/chat.md › The full page): tafs cloud's line, written whole
/// ("Handling 11 · 2 need you"). A tap opens the full page. Drawn only when tafs cloud sends `handling_count` with a line.
struct HandlingLine: View {
    let line: String
    let open: () -> Void

    var body: some View {
        Button(action: open) {
            HStack(spacing: 8) {
                Text(verbatim: line).scaledFont(13, weight: .semibold, relativeTo: .subheadline).foregroundColor(Theme.ink)
                Spacer(minLength: 0)
                Image(systemName: "chevron.forward").font(.footnote).foregroundColor(Theme.dim).accessibilityHidden(true)
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 10).fill(Theme.ink.opacity(0.04)))
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("handling.line")
    }
}

/// The full page, as Coach's is drawn: tafs cloud's groups and titles (Needs you first), each row as the chat's block
/// draws it, and the next page read as the person reaches the end. Every row opens what tafs cloud says (`open`); Back
/// closes the page.
struct HandlingPageView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    let taf: String
    let opens: (TafsCloud.Handling.Open) -> Void
    @State private var page: TafsCloud.HandlingPage?
    @State private var problem: String?
    @State private var loading = false

    var body: some View {
        NavigationStack {
            List {
                if let page {
                    ForEach(Array(page.sections.enumerated()), id: \.offset) { _, section in
                        Section {
                            ForEach(section.rows) { row in
                                Button { if let open = row.open { dismiss(); opens(open) } } label: { HandlingBlock.Line(row: row) }
                                    .disabled(row.open == nil)
                                    .accessibilityIdentifier("handling.page.row")
                            }
                        } header: {
                            Text(verbatim: section.title).accessibilityAddTraits(.isHeader)
                        }
                    }
                    if page.next != nil {
                        ProgressView().frame(maxWidth: .infinity).onAppear { Task { await more() } }
                    }
                } else if let problem {
                    Text(verbatim: problem).foregroundColor(Theme.dim)
                } else {
                    ProgressView().frame(maxWidth: .infinity)
                }
            }
            .navigationTitle(Words.Chat.Handling.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(Words.Common.back) { dismiss() }.accessibilityIdentifier("handling.page.back")
                }
            }
        }
        .task { await first() }
    }

    private func first() async {
        do {
            page = try await model.cloud.handlingPage(taf: taf)
        } catch {
            problem = "\(error.localizedDescription)"
        }
    }

    private func more() async {
        guard !loading, let now = page, let cursor = now.next else { return }
        loading = true
        defer { loading = false }
        guard let later = try? await model.cloud.handlingPage(taf: taf, cursor: cursor) else { return }
        page = now.appending(later)
    }
}
