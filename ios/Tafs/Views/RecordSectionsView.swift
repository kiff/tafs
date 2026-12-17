import SwiftUI

/// Activity as the record (the support taf's frames, frame 5), as Android's `RecordSections`: tafs cloud's served sections,
/// cases then senders the door doesn't know, each under its own title and grouped by the served day, 20 rows a page, the next
/// read as a section's end comes into view (one read at a time, each row once: `ActivitySection.join`). No buttons: a row opens
/// its case or its door, and a case waiting on the person carries the one link to where it's answered. Every word is tafs
/// cloud's; the app only lays them out. Where tafs cloud serves no sections yet, `fallback` draws the case list as today.
struct RecordSectionsView<Fallback: View>: View {
    typealias Section = TafsCloud.ActivitySection
    /// Reads one page of a section: nil where tafs cloud serves none (404); a failure throws.
    let load: (_ kind: String, _ cursor: String?) async throws -> Section?
    let key: String
    let open: (Section.Open) -> Void
    let openChat: () -> Void
    let fallback: () -> Fallback

    init(load: @escaping (_ kind: String, _ cursor: String?) async throws -> Section?, key: String,
         open: @escaping (Section.Open) -> Void, openChat: @escaping () -> Void, @ViewBuilder fallback: @escaping () -> Fallback) {
        self.load = load; self.key = key; self.open = open; self.openChat = openChat; self.fallback = fallback
    }

    @State private var pages: [String: [Section]] = [:]
    @State private var unserved = false
    @State private var error: String?
    @State private var reading: Set<String> = []
    @State private var failed: [String: String] = [:]
    /// The cursors each section has read a page for: a `next` that's one of them (sent back as given, or come round again)
    /// ends that section's paging, so a cursor that doesn't move never loads forever.
    @State private var readCursors: [String: Set<String>] = [:]

    var body: some View {
        Group {
            if unserved {
                fallback()
            } else {
                VStack(alignment: .leading, spacing: 10) {
                    if let error {
                        Text(error).scaledFont(13).foregroundColor(Theme.no)
                        Button(Words.Common.tryAgain) { Task { await first() } }
                            .scaledFont(14, weight: .semibold).foregroundColor(Theme.amberText)
                    }
                    ForEach(Section.kinds, id: \.self) { kind in section(kind) }
                }
            }
        }
        .task(id: key) { await first() }
    }

    @ViewBuilder private func section(_ kind: String) -> some View {
        let shown = pages[kind] ?? []
        let entries = Section.join(shown)
        if !entries.isEmpty, let firstPage = shown.first {
            VStack(alignment: .leading, spacing: 8) {
                Eyebrow(text: firstPage.title)
                ForEach(Array(entries.enumerated()), id: \.element.id) { i, entry in
                    if !entry.dayTitle.isEmpty, i == 0 || entries[i - 1].dayTitle != entry.dayTitle {
                        Text(entry.dayTitle).scaledFont(12, weight: .semibold, relativeTo: .caption).foregroundColor(Theme.dim)
                    }
                    SectionRow(entry: entry, open: { if let o = entry.open { open(o) } }, openChat: openChat)
                }
                if let cursor = Self.nextCursor(shown, read: readCursors[kind] ?? []) {
                    if let why = failed[kind] {
                        Text(why).scaledFont(13).foregroundColor(Theme.no)
                        Button(Words.Common.tryAgain) { more(kind, cursor) }
                            .scaledFont(14, weight: .semibold).foregroundColor(Theme.amberText)
                            .accessibilityIdentifier("record-retry-\(kind)")
                    } else {
                        // Read as it comes into view: the record sits in Activity's lazy list.
                        Text(Words.Common.loading).scaledFont(13).foregroundColor(Theme.dim)
                            .onAppear { more(kind, cursor) }
                            .accessibilityIdentifier("record-more-\(kind)")
                    }
                }
            }
            .accessibilityIdentifier("record-section-\(kind)")
        }
    }

    /// The next page's cursor, unless it's one this section has already read.
    static func nextCursor(_ shown: [Section], read: Set<String>) -> String? {
        guard let next = shown.last?.next, !next.isEmpty, !read.contains(next) else { return nil }
        return next
    }

    private func first() async {
        error = nil
        var read: [String: Section] = [:]
        do {
            for kind in Section.kinds {
                // Sections come together or not at all: one tafs cloud doesn't serve yet leaves the case list as today.
                guard let page = try await load(kind, nil) else { unserved = true; return }
                read[kind] = page
            }
        } catch {
            self.error = Words.Door.notRead
            return
        }
        unserved = false
        pages = read.mapValues { [$0] }
        readCursors = [:]; failed = [:]; reading = []
    }

    private func more(_ kind: String, _ cursor: String) {
        guard !reading.contains(kind), !(readCursors[kind] ?? []).contains(cursor) else { return }
        reading.insert(kind)
        failed[kind] = nil
        Task {
            do {
                if let page = try await load(kind, cursor) {
                    readCursors[kind, default: []].insert(cursor)
                    pages[kind, default: []].append(page)
                }
            } catch {
                failed[kind] = Words.Door.notRead
            }
            reading.remove(kind)
        }
    }
}

/// One row of the record: what happened, when, and where its answer is; a tap opens its case or its door.
struct SectionRow: View {
    let entry: TafsCloud.ActivitySection.Entry
    let open: () -> Void
    let openChat: () -> Void

    var body: some View {
        Panel {
            Button(action: open) {
                VStack(alignment: .leading, spacing: 4) {
                    HStack(alignment: .top, spacing: 8) {
                        Text(entry.title).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink).lineLimit(2)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        if !entry.time.isEmpty { Text(entry.time).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim) }
                    }
                    if let subject = entry.subject, subject != entry.title {
                        Text(subject).scaledFont(13).foregroundColor(Theme.soft).lineLimit(2)
                    }
                    // Its state as a chip, in tafs cloud's words (a row's `line`), then where it came from (`source_line`).
                    if let line = entry.line {
                        Text(line).scaledFont(12, weight: .semibold, relativeTo: .caption).foregroundColor(Theme.soft)
                            .padding(.horizontal, 7).padding(.vertical, 2)
                            .background(Theme.soft.opacity(0.12)).clipShape(Capsule())
                    }
                    if let source = entry.sourceLine { Text(source).scaledFont(13).foregroundColor(Theme.dim) }
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.drivablePlain)
            .accessibilityIdentifier("record-row-\(entry.id)")
            if let link = entry.link {
                Button(link, action: openChat)
                    .scaledFont(13, weight: .semibold).foregroundColor(Theme.amberText)
                    .buttonStyle(.drivablePlain)
                    .accessibilityIdentifier("record-link-\(entry.id)")
            }
        }
    }
}
