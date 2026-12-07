import Foundation

/// A taf's result in its chat (tafs cloud's `docs/api.md`, "A run's result"): what a run no person's chat, agent or door
/// started (an app's event, its timetable, Run now) found, as a card in the taf's chat, never a notification. tafs cloud
/// serves one item per run in `GET /v1/tafs/{id}/conversation`'s `results`, replaced in place by its id as the run goes on.
///
/// Every word in it may be a stranger's (an email's sender): it's drawn as plain text, with no link made tappable, no image
/// or file it names loaded and no markup drawn, and nothing acts on it. The result is checked again here as tafs cloud checks
/// it (`result.ts`, `checkedResult`): its kind, its caps, and plain text only, as Linux's `taf_result`; the pinned
/// `vectors/taf-result.json` holds the cases. A kind this app doesn't know is drawn by its title and `spoken.short` alone.
extension TafsCloud {
    struct TafResult: Equatable {
        /// The kind a result was written as.
        enum Kind: String, Equatable { case summary, list, table }

        /// What the voice says: `short` first, then `more` if the person wants more.
        struct Spoken: Equatable {
            let short: String
            let more: String?
        }

        /// A long result's file, in Files for everyone on the account (`GET /v1/files/{id}`).
        struct File: Equatable {
            let id: String
            let name: String
            /// Its media type: CSV, plain text, Markdown or JSON.
            let media: String
            let size: Int
        }

        struct Field: Equatable {
            let label: String
            let value: String
        }

        /// A result's body, by its kind.
        enum Body: Equatable {
            /// Its text, then its fields.
            case summary(text: String?, fields: [Field])
            /// Its items, numbered by the app.
            case list([String])
            /// Its columns and rows, one cell per column.
            case table(columns: [String], rows: [[String]])
            /// Past what a card holds: the file kiff/agents made from the body written as `of`.
            case file(of: Kind, file: File)
            /// A kind this app doesn't know: its title and `spoken.short` alone.
            case other
        }

        let title: String
        let spoken: Spoken
        let body: Body

        /// What a card holds: past these, kiff/agents keeps the body as a file (`CARD`).
        static let cardItems = 50
        static let cardRows = 20
        static let cardText = 20_000

        /// The most one result carries, as kiff/agents' result tool and tafs cloud check it (`RESULT_MAX`).
        private static let titleMax = 80
        private static let shortMax = 280
        private static let moreMax = 1_200
        private static let fieldsMax = 20
        private static let fieldLabelMax = 60
        private static let fieldValueMax = 1_000
        private static let itemMax = 2_000
        private static let columnsMax = 30
        private static let columnMax = 60
        private static let cellMax = 2_000
        private static let fileTypes: Set<String> = ["text/csv", "text/plain", "text/markdown", "application/json"]

        /// Whether a character stays in plain text: line breaks, tabs and the zero-width non-joiner and joiner do; every
        /// other control or format character, and U+FFFD, don't (`plain.ts`).
        static func kept(_ s: Unicode.Scalar) -> Bool {
            switch s {
            case "\n", "\t", "\u{200C}", "\u{200D}": return true
            case "\u{FFFD}": return false
            default:
                switch s.properties.generalCategory {
                case .control, .format: return false
                default: return true
                }
            }
        }

        /// Text as plain text: every control, format or direction character taken out but line breaks, tabs and the
        /// joiners, then trimmed (`plain`).
        static func plain(_ s: String) -> String {
            var out = String.UnicodeScalarView()
            out.append(contentsOf: s.unicodeScalars.filter(kept))
            return String(out).trimmingCharacters(in: .whitespacesAndNewlines)
        }

        /// Plain text on one line, its spaces each one (`line`).
        static func line(_ s: String) -> String {
            plain(s).split(whereSeparator: \.isWhitespace).joined(separator: " ")
        }

        /// Characters as tafs cloud counts them: code points.
        static func chars(_ s: String) -> Int { s.unicodeScalars.count }

        /// A file's id as tafs cloud makes one.
        static func fileID(_ id: String) -> Bool {
            (1...64).contains(id.utf8.count) && id.unicodeScalars.allSatisfy {
                $0.isASCII && (CharacterSet.alphanumerics.contains($0) || $0 == "_" || $0 == "-")
            }
        }

        /// A result as tafs cloud serves it, checked again as tafs cloud checks it (`checkedResult`): its kind known, each
        /// word within its cap and plain text, its body the kind's (or, for a file, the file alone). Anything else is nil,
        /// and the run's plain answer stands. A kind this app doesn't know, with a title and a `spoken.short` that check, is
        /// `.other`.
        static func read(_ v: JSONValue?) -> TafResult? {
            guard let r = v?.object else { return nil }
            let title = line(r["title"]?.string ?? "")
            let sp = r["spoken"]?.object ?? [:]
            let short = line(sp["short"]?.string ?? "")
            let more = plain(sp["more"]?.string ?? "")
            guard !title.isEmpty, chars(title) <= titleMax, !short.isEmpty, chars(short) <= shortMax, chars(more) <= moreMax
            else { return nil }
            let spoken = Spoken(short: short, more: more.isEmpty ? nil : more)
            guard let kind = r["kind"]?.string else { return nil }
            let body: Body
            if kind == "file" {
                guard let f = file(r) else { return nil }
                body = f
            } else if let k = Kind(rawValue: kind) {
                guard let b = Self.body(k, r["body"]) else { return nil }
                body = b
            } else {
                body = .other
            }
            return TafResult(title: title, spoken: spoken, body: body)
        }

        private static func file(_ r: [String: JSONValue]) -> Body? {
            guard let of = r["of"]?.string.flatMap(Kind.init(rawValue:)), let f = r["file"]?.object,
                  case .number(let size)? = f["size"] else { return nil }
            let id = f["id"]?.string ?? ""
            let name = line(f["name"]?.string ?? "")
            let media = f["type"]?.string ?? ""
            guard fileID(id), !name.isEmpty, fileTypes.contains(media), size >= 0, size.isFinite else { return nil }
            return .file(of: of, file: File(id: id, name: name, media: media, size: Int(size)))
        }

        private static func body(_ kind: Kind, _ v: JSONValue?) -> Body? {
            let b: [String: JSONValue]
            switch v {
            case nil, .null?: b = [:]
            case .object(let o)?: b = o
            default: return nil
            }
            func has(_ k: String) -> Bool { b[k] != nil }
            let values = { (k: String) -> [JSONValue] in b[k]?.array ?? [] }
            switch kind {
            case .summary:
                if has("items") || has("columns") || has("rows") { return nil }
                let text = plain(b["text"]?.string ?? "")
                let fields = values("fields").map { f -> Field in
                    let o = f.object ?? [:]
                    return Field(label: line(o["label"]?.string ?? ""), value: line(o["value"]?.string ?? ""))
                }
                guard !(text.isEmpty && fields.isEmpty), chars(text) <= cardText, fields.count <= fieldsMax,
                      !fields.contains(where: { $0.label.isEmpty || chars($0.label) > fieldLabelMax || chars($0.value) > fieldValueMax })
                else { return nil }
                return .summary(text: text.isEmpty ? nil : text, fields: fields)
            case .list:
                if has("text") || has("fields") || has("columns") || has("rows") { return nil }
                let items = values("items").map { plain($0.string ?? "") }
                guard !items.isEmpty, items.count <= cardItems, !items.contains(where: { $0.isEmpty || chars($0) > itemMax }),
                      items.reduce(0, { $0 + chars($1) }) <= cardText else { return nil }
                return .list(items)
            case .table:
                if has("text") || has("fields") || has("items") { return nil }
                let columns = values("columns").map { line($0.string ?? "") }
                guard !columns.isEmpty, columns.count <= columnsMax, !columns.contains(where: { $0.isEmpty || chars($0) > columnMax })
                else { return nil }
                var rows: [[String]] = []
                for row in values("rows") {
                    guard let cells = row.array, cells.count == columns.count else { return nil }
                    var out: [String] = []
                    for c in cells {
                        guard let s = c.string else { return nil }
                        let cell = line(s)
                        guard chars(cell) <= cellMax else { return nil }
                        out.append(cell)
                    }
                    rows.append(out)
                }
                let all = columns.reduce(0, { $0 + chars($1) }) + rows.joined().reduce(0, { $0 + chars($1) })
                guard rows.count <= cardRows, all <= cardText else { return nil }
                return .table(columns: columns, rows: rows)
            }
        }

        /// As tafs cloud serves it: what the cases compare.
        var json: JSONValue {
            var spokenOut: [String: JSONValue] = ["short": .string(spoken.short)]
            if let m = spoken.more { spokenOut["more"] = .string(m) }
            var out: [String: JSONValue] = ["title": .string(title), "spoken": .object(spokenOut)]
            switch body {
            case .summary(let text, let fields):
                out["kind"] = .string("summary")
                var b: [String: JSONValue] = [:]
                if let text { b["text"] = .string(text) }
                if !fields.isEmpty {
                    b["fields"] = .array(fields.map { .object(["label": .string($0.label), "value": .string($0.value)]) })
                }
                out["body"] = .object(b)
            case .list(let items):
                out["kind"] = .string("list")
                out["body"] = .object(["items": .array(items.map(JSONValue.string))])
            case .table(let columns, let rows):
                out["kind"] = .string("table")
                out["body"] = .object(["columns": .array(columns.map(JSONValue.string)),
                                       "rows": .array(rows.map { .array($0.map(JSONValue.string)) })])
            case .file(let of, let file):
                out["kind"] = .string("file")
                out["of"] = .string(of.rawValue)
                out["file"] = .object(["id": .string(file.id), "name": .string(file.name), "type": .string(file.media),
                                       "size": .number(Double(file.size))])
            case .other:
                break
            }
            return .object(out)
        }

        /// What ▶ reads, in order, as the voice does (work#337's card): `spoken.short`; then a list's items one by one;
        /// never a table cell by cell; for a file, that it's in the chat as a file, never the file. Then `spoken.more`, only
        /// if the person asks for more. The words are read as plain text and acted on by nothing.
        var readAloud: [String] {
            switch body {
            case .list(let items): return [spoken.short] + items
            case .file: return [spoken.short, Words.Result.inChatAsFile]
            default: return [spoken.short]
            }
        }
    }

    /// One run's item in the taf's chat (`ThreadResult`), keyed by `id` and replaced in place.
    struct RunResult: Equatable, Identifiable {
        /// Where a run is.
        enum State: Equatable {
            case working
            /// Waiting on an app's event (`waits_on: "app"`), else on the person, as Needs you says.
            case waiting(onApp: Bool)
            case done
            /// Failed, stopped or cut short.
            case stopped
        }

        /// `result.<run>`.
        let id: String
        /// When the run started.
        let at: Date
        let session: String
        let run: String
        /// Where the run came from, in tafs cloud's words ("By Outlook · new email").
        let from: String
        var state: State
        let result: TafResult?
        /// A done run's plain answer when it kept no result, at most a card's characters.
        let answer: String?
        /// The answer was longer.
        let answerCut: Bool

        /// One of the thread's `results`, leniently: one the app can't read is nil, never the thread with it. A result that
        /// doesn't check is nil, and the item stands with its answer.
        static func read(_ v: JSONValue) -> RunResult? {
            guard let r = v.object, let id = r["id"]?.string, id.hasPrefix("result."),
                  let at = r["at"]?.string.flatMap(date) else { return nil }
            let state: State
            switch r["state"]?.string {
            case "working": state = .working
            case "waiting": state = .waiting(onApp: r["waits_on"]?.string == "app")
            case "done": state = .done
            case "stopped": state = .stopped
            default: return nil
            }
            // Each optional field is a string or absent: another type is no item, as Linux reads it.
            for key in ["session", "run", "from", "answer"] {
                if let x = r[key], x != .null, x.string == nil { return nil }
            }
            let plainAnswer = TafResult.plain(r["answer"]?.string ?? "")
            let answer = plainAnswer.isEmpty ? nil : plainAnswer
            // At most a card's characters, as tafs cloud cuts it, never inside one.
            let over = answer.map { TafResult.chars($0) > TafResult.cardText } ?? false
            let kept = answer.map { a -> String in
                var out = String.UnicodeScalarView()
                out.append(contentsOf: a.unicodeScalars.prefix(TafResult.cardText))
                return String(out)
            }
            return RunResult(id: id, at: at, session: r["session"]?.string ?? "", run: r["run"]?.string ?? "",
                             from: TafResult.line(r["from"]?.string ?? ""), state: state, result: TafResult.read(r["result"]),
                             answer: kept, answerCut: kept != nil && (over || r["answer_cut"] == .bool(true)))
        }

        /// Whether the run's result is still to come: the chat reads its thread again until it's done or stopped.
        var toCome: Bool {
            switch state {
            case .working, .waiting: return true
            case .done, .stopped: return false
            }
        }

        /// One item per run id, as the Mac keeps them: a later item with an id already seen replaces the earlier one in its
        /// place, so a run goes on in one card.
        static func unique(_ items: [RunResult]) -> [RunResult] {
            var at: [String: Int] = [:]
            var out: [RunResult] = []
            for item in items {
                if let i = at[item.id] { out[i] = item } else { at[item.id] = out.count; out.append(item) }
            }
            return out
        }

        private static func date(_ raw: String) -> Date? {
            let precise = ISO8601DateFormatter()
            precise.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            return precise.date(from: raw) ?? ISO8601DateFormatter().date(from: raw)
        }
    }

    /// What a result's card shows under its head.
    enum ResultCardBody: Equatable {
        /// Still going, waiting, or stopped with nothing kept: the app's line.
        case note(String)
        /// A summary's text, then its fields.
        case summary(text: String?, fields: [TafResult.Field])
        /// A list's items, numbered.
        case list([String])
        /// A table's columns in full, then its rows.
        case table(columns: [String], rows: [[String]])
        /// A long result: `spoken.short`, then the file to open ("Refunds, week 49.csv · 1.2 kB").
        case file(short: String, file: TafResult.File, line: String)
        /// A kind this app doesn't know: `spoken.short`.
        case short(String)
        /// A done run's plain answer, with no result kept; `cut` when it was longer.
        case answer(text: String, cut: Bool)
    }

    /// A result's card in the taf's chat (work#337's card), as Linux's `ResultLines`.
    struct ResultCard: Equatable {
        /// `result.<run>`: the card is replaced in place by it.
        let id: String
        /// Where it came from, in tafs cloud's words ("By Outlook · new email"); the time is drawn beside it.
        let from: String
        let at: Date
        /// The card's kind ("Summary", "List · 3 items", "Table · 2 rows"); nil without a result, or for a kind this app
        /// doesn't know.
        let head: String?
        let title: String?
        let body: ResultCardBody
        /// What ▶ reads, in order; nil without a result, or while the run is working.
        let readAloud: [String]?
        /// What "Want more?" reads: when the taf wrote more, once the run is no longer working.
        let more: String?

        /// The card's lines, in the app's language. Nil for a done run with neither a result nor an answer: nothing to show.
        init?(_ r: RunResult) {
            let head: String?
            let body: ResultCardBody
            switch (r.result, r.state) {
            case (let res?, _):
                switch res.body {
                case .summary(let text, let fields):
                    head = Words.Result.Kind.summary
                    body = .summary(text: text, fields: fields)
                case .list(let items):
                    head = "\(Words.Result.Kind.list) · \(Words.Result.items(count: items.count))"
                    body = .list(items)
                case .table(let columns, let rows):
                    head = "\(Words.Result.Kind.table) · \(Words.Result.rows(count: rows.count))"
                    body = .table(columns: columns, rows: rows)
                case .file(_, let file):
                    head = Words.Result.Kind.file
                    body = .file(short: res.spoken.short, file: file, line: "\(file.name) · \(ByteCountFormatter.string(fromByteCount: Int64(file.size), countStyle: .file))")
                case .other:
                    head = nil
                    body = .short(res.spoken.short)
                }
            case (nil, .working):
                head = nil
                body = .note(Words.Result.reading)
            case (nil, .waiting(let onApp)):
                head = nil
                body = .note(onApp ? Words.Taf.State.waiting : Words.Chat.waitingForYou)
            case (nil, .stopped):
                head = nil
                body = r.answer.map { .answer(text: $0, cut: r.answerCut) } ?? .note(Words.Coach.stoppedPartWayBeforeFinished)
            case (nil, .done):
                guard let a = r.answer else { return nil }
                head = nil
                body = .answer(text: a, cut: r.answerCut)
            }
            self.id = r.id
            self.from = r.from
            self.at = r.at
            self.head = head
            self.title = r.result?.title
            self.body = body
            // Nothing is read aloud while the run is still working, even with a result already in (the stream's `result`, before
            // the run ends), as Android and the Mac: ▶ and "Want more?" come once it's no longer working.
            let speaks = r.state != .working
            self.readAloud = speaks ? r.result?.readAloud : nil
            self.more = speaks ? r.result?.spoken.more : nil
        }

        /// What a screen reader says for the card as a whole: where it came from, its kind, its title.
        func label(time: String) -> String {
            [from.isEmpty ? time : "\(from) · \(time)", head, title].compactMap { $0 }.joined(separator: ", ")
        }
    }
}

extension JSONValue {
    var object: [String: JSONValue]? { if case .object(let o) = self { return o }; return nil }
    var array: [JSONValue]? { if case .array(let a) = self { return a }; return nil }
    var string: String? { if case .string(let s) = self { return s }; return nil }
}
