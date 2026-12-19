import Foundation

extension TafsCloud {
    /// The taf's running list, one block of its chat (docs/chat.md › What I'm handling): its open cases and its scheduled
    /// runs paused on the person, as tafs cloud serves them beside the thread (`handling`, `more`). Served only while that
    /// block's switch is on, so an absent list draws nothing, and nothing else in the chat reads it. As the Mac's `Handling`.
    struct Handling: Equatable {
        enum Kind: Equatable { case caseItem, run }
        enum State: Equatable { case waitingOnYou, working, waitingOnThem, other }

        struct Row: Equatable, Identifiable {
            /// The case's or the run's id.
            let item: String
            let kind: Kind
            let state: State
            /// tafs cloud's own words for the state ("Needs you"), drawn as served.
            let line: String
            let since: Date?
            /// A case's door, by its name in the person's language as tafs cloud serves it ("Email"): never a writer's words.
            let door: String?
            /// What a tap opens, as tafs cloud says (the full page's rows; every row opens something there): nil when it
            /// says nothing the app can open.
            var open: Open? = nil
            var id: String { item }
        }

        /// A row's `open`: a case of a taf, or a run's activity. Only these two, each with its ids.
        enum Open: Equatable {
            case caseItem(taf: String, id: String)
            case run(taf: String, id: String)
        }

        let rows: [Row]
        /// How many more items the list holds past the served ones.
        let more: Int

        var isEmpty: Bool { rows.isEmpty && more == 0 }

        /// The served list, read leniently: a row without an id, a known kind or its line is left out and the rest still
        /// draw; a list that isn't one is no list, never a failed chat.
        struct Served: Decodable {
            let rows: [Row]
            init(from decoder: Decoder) throws {
                var list = try decoder.unkeyedContainer()
                var rows: [Row] = []
                while !list.isAtEnd {
                    if let one = try? list.decode(One.self) {
                        if let row = one.row { rows.append(row) }
                    } else { _ = try? list.decode(Skipped.self) }
                }
                self.rows = rows
            }
            private struct Skipped: Decodable {}
        }

        /// `more`, read leniently: a count of another shape, or below zero, is none.
        struct Count: Decodable {
            let count: Int
            init(from decoder: Decoder) throws { count = max(0, (try? decoder.singleValueContainer().decode(Int.self)) ?? 0) }
        }

        /// One served row: nil when it has no id, no known kind or no line.
        struct One: Decodable {
            let row: Row?
            enum Keys: String, CodingKey { case item, kind, state, line, since, door, open }
            struct Opens: Decodable { let screen: String?; let taf: String?; let `case`: String?; let run: String? }
            init(from decoder: Decoder) throws {
                guard let c = try? decoder.container(keyedBy: Keys.self) else { row = nil; return }
                func text(_ key: Keys) -> String? { Handling.shown((try? c.decodeIfPresent(String.self, forKey: key)) ?? nil) }
                guard let item = text(.item), let line = text(.line) else { row = nil; return }
                let kind: Kind
                switch (try? c.decodeIfPresent(String.self, forKey: .kind)) ?? nil {
                case "case": kind = .caseItem
                case "run": kind = .run
                default: row = nil; return
                }
                let state: State
                switch (try? c.decodeIfPresent(String.self, forKey: .state)) ?? nil {
                case "waiting_on_you": state = .waitingOnYou
                case "working": state = .working
                case "waiting_on_them": state = .waitingOnThem
                default: state = .other
                }
                var opens: Open?
                if let o = (try? c.decodeIfPresent(Opens.self, forKey: .open)) ?? nil, let taf = Handling.shown(o.taf) {
                    switch o.screen {
                    case "case": opens = Handling.shown(o.case).map { .caseItem(taf: taf, id: $0) }
                    case "activity": opens = Handling.shown(o.run).map { .run(taf: taf, id: $0) }
                    default: opens = nil
                    }
                }
                row = Row(item: item, kind: kind, state: state, line: line, since: text(.since).flatMap(HomeTaf.time),
                          door: kind == .caseItem ? text(.door) : nil, open: opens)
            }
        }

        /// A served word as drawn: direction, zero-width and invisible characters dropped (as tafs cloud drops them from
        /// names), each control character a space; nil when nothing is left, or only B2i's characters and spaces
        /// (`KIFFMapping.drawsNothingAlone`), which are kept as sent inside real words.
        static func shown(_ text: String?) -> String? {
            guard let text else { return nil }
            var kept = String.UnicodeScalarView()
            for s in text.unicodeScalars {
                if FileText.isDirection(s) || hidden(s) { continue }
                kept.append(FileText.isControl(s) ? " " : s)
            }
            let clean = String(kept).trimmingCharacters(in: .whitespacesAndNewlines)
            return clean.unicodeScalars.allSatisfy({ KIFFMapping.drawsNothingAlone($0) || $0.properties.isWhitespace }) ? nil : clean
        }

        /// Zero-width and invisible characters, deprecated format characters and tags: U+00AD, U+180E, U+200B–U+200D,
        /// U+2060–U+2064, U+FEFF, U+206A–U+206F, U+E0000–U+E007F.
        static func hidden(_ s: Unicode.Scalar) -> Bool {
            let v = s.value
            return v == 0xAD || v == 0x180E || (0x200B...0x200D).contains(v) || (0x2060...0x2064).contains(v) || v == 0xFEFF
                || (0x206A...0x206F).contains(v) || (0xE0000...0xE007F).contains(v)
        }
    }
}
