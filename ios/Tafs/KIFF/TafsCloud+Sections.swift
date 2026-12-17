import Foundation

extension TafsCloud {
    /// Activity as the record, in sections (the support taf's frames, as Android's `ActivitySection`): a taf's cases, and
    /// messages from senders its door doesn't know, each a list of rows saying what happened and when, 20 a page with its own
    /// `next` (`GET /v1/tafs/{id}/activity/sections/{cases | unknown}`). A row has no buttons: it only opens where its item is,
    /// a case's thread or the door's page. Every word is tafs cloud's; the app only lays them out.
    struct ActivitySection: Decodable, Equatable {
        var kind = ""
        /// The section's title in the person's language ("Cases"), tafs cloud's.
        var title = ""
        var entries: [Entry] = []
        /// The cursor for the next 20, while more remain.
        var next: String?

        /// The sections Activity reads, in the order it draws them.
        static let kinds = ["cases", "unknown"]

        init(kind: String = "", title: String = "", entries: [Entry] = [], next: String? = nil) {
            self.kind = kind; self.title = title; self.entries = entries; self.next = next
        }
        enum CodingKeys: String, CodingKey { case kind, title, entries, next }
        /// A section that isn't an object reads as empty; a row that doesn't read is left out, never the section.
        init(from decoder: Decoder) throws {
            guard let c = try? decoder.container(keyedBy: CodingKeys.self) else { return }
            kind = ((try? c.decodeIfPresent(String.self, forKey: .kind)) ?? nil) ?? ""
            title = KIFFMapping.visible(((try? c.decodeIfPresent(String.self, forKey: .title)) ?? nil) ?? "")
            struct Lenient: Decodable { let entry: Entry?; init(from d: Decoder) throws { entry = try? Entry(from: d) } }
            entries = (((try? c.decodeIfPresent([Lenient].self, forKey: .entries)) ?? nil) ?? []).compactMap(\.entry).filter { !$0.id.isEmpty }
            let raw = ((try? c.decodeIfPresent(String.self, forKey: .next)) ?? nil) ?? ""
            next = raw.isEmpty ? nil : raw
        }

        struct Entry: Decodable, Equatable, Identifiable {
            var id = ""
            /// `case` or `knock`.
            var kind = ""
            /// tafs cloud's words for the row: a case's handle, else its subject; a knock's line.
            var title = ""
            /// A case's own subject, beside its handle.
            var subject: String?
            var line: String?
            var sourceLine: String?
            /// When it last moved and its day's title, by the served date rule.
            var time = ""
            var dayTitle = ""
            var at = ""
            var open: Open?
            /// For a case waiting on the person: where its answer is, in words ("Answer in Refunds's chat").
            var link: String?

            enum CodingKeys: String, CodingKey {
                case id, kind, title, subject, line, time, at, open, link
                case sourceLine = "source_line", dayTitle = "day_title"
            }
            init(id: String = "", kind: String = "", title: String = "", time: String = "", dayTitle: String = "", at: String = "",
                 open: Open? = nil, link: String? = nil) {
                self.id = id; self.kind = kind; self.title = title; self.time = time; self.dayTitle = dayTitle; self.at = at
                self.open = open; self.link = link
            }
            /// Words that aren't text are left out, never the row; every word is drawn without direction characters.
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                func text(_ key: CodingKeys) -> String? {
                    guard let raw = (try? c.decodeIfPresent(String.self, forKey: key)) ?? nil else { return nil }
                    let shown = KIFFMapping.visible(raw).trimmingCharacters(in: .whitespacesAndNewlines)
                    return shown.isEmpty ? nil : shown
                }
                id = (try? c.decode(String.self, forKey: .id)) ?? ""
                kind = text(.kind) ?? ""; title = text(.title) ?? ""; subject = text(.subject); line = text(.line)
                sourceLine = text(.sourceLine); time = text(.time) ?? ""; dayTitle = text(.dayTitle) ?? ""
                at = (try? c.decode(String.self, forKey: .at)) ?? ""
                open = (try? c.decodeIfPresent(Open.self, forKey: .open)) ?? nil
                link = text(.link)
            }
        }

        /// Where a row opens: `{screen: "case", taf, case}` or `{screen: "door", taf, door}`.
        struct Open: Decodable, Equatable {
            var screen: String
            var taf: String?
            var `case`: String?
            var door: String?
        }

        /// A section's pages read so far, as one list in their served order: each row once, as its newest read has it (the
        /// latest `at`, and on a tie the later page), so a row that moved between two reads isn't drawn twice.
        static func join(_ pages: [ActivitySection]) -> [Entry] {
            var newest: [String: (page: Int, at: String)] = [:]
            for (p, page) in pages.enumerated() {
                for e in page.entries {
                    if let seen = newest[e.id], !(e.at > seen.at || (e.at == seen.at && p >= seen.page)) { continue }
                    newest[e.id] = (p, e.at)
                }
            }
            var taken = Set<String>()
            return pages.enumerated().flatMap { p, page in
                page.entries.filter { newest[$0.id]?.page == p && taken.insert($0.id).inserted }
            }
        }
    }

    static func sectionPath(_ taf: String, kind: String, cursor: String?) -> String {
        let id = taf.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(CharacterSet(charactersIn: "/"))) ?? taf
        let k = kind.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? kind
        return "/v1/tafs/\(id)/activity/sections/\(k)" + (cursor.map {
            "?cursor=" + ($0.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? $0)
        } ?? "")
    }

    /// One page of a section. Nil where tafs cloud serves no sections yet (404), so Activity draws its case list as today;
    /// any other failure is thrown.
    func activitySection(_ taf: String, kind: String, cursor: String? = nil) async throws -> ActivitySection? {
        do {
            return try await send("GET", Self.sectionPath(taf, kind: kind, cursor: cursor))
        } catch let e as CloudError where e.status == 404 {
            return nil
        }
    }
}
