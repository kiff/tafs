import Foundation

extension TafsCloud {
    /// The running list's full page (the owner's yes on its redraw, without search; docs/chat.md › The full page): tafs
    /// cloud's groups, Needs you first, then Today, This week and Earlier, read a page at a time as the person scrolls.
    /// tafs cloud decides the groups and their titles in the person's language, so the app never works out a day or a week.
    /// As the Mac's `HandlingPage`.
    struct HandlingPage: Equatable {
        /// A group, as tafs cloud names it; one this app doesn't know keeps its own title.
        enum Group: Equatable {
            case needYou, today, thisWeek, earlier
            case other(String)

            init(_ word: String) {
                switch word {
                case "need_you": self = .needYou
                case "today": self = .today
                case "this_week": self = .thisWeek
                case "earlier": self = .earlier
                default: self = .other(word)
                }
            }
        }

        /// One group as drawn: its title, tafs cloud's, and its rows.
        struct Section: Equatable {
            let group: Group
            let title: String
            let rows: [Handling.Row]
        }

        let sections: [Section]
        /// The next page's cursor; nil on the last page.
        let next: String?

        /// Every list pages at 20: tafs cloud serves 1–20, and 20 when none is asked.
        static let maxLimit = 20
        static let defaultLimit = 20

        /// tafs cloud's page, read leniently: a group with no title or no row it can draw isn't drawn, and a row is read as
        /// the chat's rows are (`Handling.One`). Nil for a body that isn't a page.
        static func read(_ body: Data) -> HandlingPage? {
            guard let object = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any],
                  let groups = object["groups"] as? [[String: Any]] else { return nil }
            var sections: [Section] = []
            for group in groups {
                guard let word = group["group"] as? String, let title = Handling.shown(group["title"] as? String),
                      let items = group["items"] as? [Any],
                      let data = try? JSONSerialization.data(withJSONObject: items),
                      let served = try? JSONDecoder().decode(Handling.Served.self, from: data) else { continue }
                if !served.rows.isEmpty { sections.append(Section(group: Group(word), title: title, rows: served.rows)) }
            }
            let next = (object["next"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            return HandlingPage(sections: sections, next: next)
        }

        /// The route for a page: the first with no cursor, then each `next`, escaped as a query value; `limit` kept to 1–20.
        static func path(taf: String, cursor: String?, limit: Int = defaultLimit) -> String {
            var query = CharacterSet.urlQueryAllowed
            query.remove(charactersIn: "&=+?#")
            var segment = CharacterSet.urlPathAllowed
            segment.remove(charactersIn: "/")
            let limit = min(max(limit, 1), maxLimit)
            let at = cursor.map { "cursor=\($0.addingPercentEncoding(withAllowedCharacters: query) ?? $0)&" } ?? ""
            return "/v1/tafs/\(taf.addingPercentEncoding(withAllowedCharacters: segment) ?? taf)/handling?\(at)limit=\(limit)"
        }

        /// This page with `later` after it: a group that goes on continues in place, and an item already shown isn't drawn
        /// twice (the first place it showed stays). The cursor is the later page's.
        func appending(_ later: HandlingPage) -> HandlingPage {
            var shown = Set(sections.flatMap { $0.rows.map(\.item) })
            var all = sections
            for section in later.sections {
                let rows = section.rows.filter { shown.insert($0.item).inserted }
                guard !rows.isEmpty else { continue }
                if let last = all.last, last.group == section.group {
                    all[all.count - 1] = Section(group: last.group, title: last.title, rows: last.rows + rows)
                } else {
                    all.append(Section(group: section.group, title: section.title, rows: rows))
                }
            }
            return HandlingPage(sections: all, next: later.next)
        }
    }

    /// The chat's one line ("Handling 11 · 2 need you"): tafs cloud's `handling_count`, written whole, so the line never
    /// depends on the rows the chat holds.
    struct HandlingCount: Equatable {
        let open: Int
        let needYou: Int
        /// The line as tafs cloud writes it; nil when it sends none.
        var line: String? = nil

        /// The count from a conversation read; nil when tafs cloud sends none, or one that isn't a count. Read with the
        /// decoder, not JSONSerialization, whose bridging takes a `true` for 1.
        static func read(_ body: Data) -> HandlingCount? {
            struct Body: Decodable { let handling_count: Count? }
            struct Count: Decodable {
                let open: Int, need_you: Int, line: String?
                enum CodingKeys: String, CodingKey { case open, need_you, line }
                init(from decoder: Decoder) throws {
                    let c = try decoder.container(keyedBy: CodingKeys.self)
                    open = try c.decode(Int.self, forKey: .open)
                    need_you = try c.decode(Int.self, forKey: .need_you)
                    // A line that isn't words is no line; the count stands.
                    line = (try? c.decodeIfPresent(String.self, forKey: .line)) ?? nil
                }
            }
            guard let count = (try? JSONDecoder().decode(Body.self, from: body))?.handling_count,
                  count.open >= 0, count.need_you >= 0, count.need_you <= count.open else { return nil }
            return HandlingCount(open: count.open, needYou: count.need_you, line: Handling.shown(count.line))
        }
    }

    /// One page of a taf's running list (`GET /v1/tafs/{id}/handling`).
    func handlingPage(taf: String, cursor: String? = nil) async throws -> HandlingPage {
        let data = try await sendData("GET", HandlingPage.path(taf: taf, cursor: cursor), body: Optional<[String: String]>.none)
        guard let page = HandlingPage.read(data) else { throw CloudError(status: 0, message: Words.Error.down) }
        return page
    }
}
