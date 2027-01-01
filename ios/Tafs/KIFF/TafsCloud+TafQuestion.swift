import Foundation

/// A taf's question (docs/chat.md › A taf's question): kiff/agents' `ask_owner` card, which a taf asks the person its run
/// acts for when it can't go on without a word or a choice. Its run waits in its chat for a day at most. A choice answers it
/// through the taf's own card route with the question's own chat; with no choices, a reply typed in that chat answers it.
/// Every word is the taf's or tafs cloud's: the app reads none of them to decide anything.
extension TafsCloud {
    /// The question in the taf's chat, as the thread has it.
    struct TafQuestionCard: Equatable, Identifiable {
        struct Option: Equatable { let label: String; let value: String }
        let id: String
        let at: Date
        let session: String
        /// The taf's own words.
        let text: String
        /// The taf's own choices; none for a question answered in words.
        let options: [Option]
        /// tafs cloud's words for how it was answered, once it was; nil while it waits.
        var answered: String?
        /// The run that asked it, as the thread serves it: what a line typed under it names (`ChatAnswers`).
        var run: String = ""

        /// One card of a thread's `components`: an `ask_owner` one with words, else nil. One the app can't read is nil too,
        /// never the thread with it. An option with no label or no value is left out.
        struct Lenient: Decodable {
            let card: TafQuestionCard?
            init(from decoder: Decoder) throws {
                struct Opt: Decodable { let label: String?; let value: String? }
                struct Component: Decodable { let type: String; let id: String; let text: String?; let options: [Opt]? }
                struct Answer: Decodable { let state: String?; let words: String? }
                struct Shown: Decodable { let at: Date; let session: String?; let run: String?; let component: Component; let answer: Answer? }
                guard let shown = try? Shown(from: decoder), shown.component.type == "ask_owner",
                      let text = shown.component.text?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else {
                    card = nil
                    return
                }
                let options = (shown.component.options ?? []).compactMap { o -> Option? in
                    guard let label = o.label?.trimmingCharacters(in: .whitespacesAndNewlines), !KIFFMapping.showsNothing(label),
                          let value = o.value, !value.isEmpty else { return nil }
                    return Option(label: label, value: value)
                }
                let answered = shown.answer.map { a in (a.words ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }
                card = TafQuestionCard(id: shown.component.id, at: shown.at, session: shown.session ?? "", text: text,
                                       options: options, answered: answered, run: shown.run ?? "")
            }
        }
    }

    /// A run of the person's own that waits on its taf's question, as Home lists it (`replies_waiting`, docs/api.md ›
    /// Replies waiting): tafs cloud's line and its way in, which opens the taf on its chat.
    struct ReplyWaiting: Decodable, Equatable, Identifiable {
        struct Words: Decodable, Equatable {
            /// "Which size should I order: Rae is waiting for your answer since 11 Nov."
            var line = ""
            /// The way in: "Open".
            var open = ""
            init(line: String = "", open: String = "") { self.line = line; self.open = open }
            enum CodingKeys: String, CodingKey { case line, open }
            init(from decoder: Decoder) throws {
                guard let c = try? decoder.container(keyedBy: CodingKeys.self) else { return }
                line = ((try? c.decodeIfPresent(String.self, forKey: .line)) ?? nil)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                open = ((try? c.decodeIfPresent(String.self, forKey: .open)) ?? nil)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            }
        }
        /// tafs cloud's id of the taf the question is on.
        var taf = ""
        var run = ""
        /// The chat the run waits in.
        var session = ""
        var card = ""
        var words = Words()
        var id: String { run }
        /// Listed only with its taf, run, chat and both of tafs cloud's lines: a row that can't be opened isn't drawn.
        var usable: Bool { !taf.isEmpty && !run.isEmpty && !session.isEmpty && !words.line.isEmpty && !words.open.isEmpty }

        init(taf: String = "", run: String = "", session: String = "", card: String = "", words: Words = Words()) {
            self.taf = taf; self.run = run; self.session = session; self.card = card; self.words = words
        }
        enum CodingKeys: String, CodingKey { case taf, run, session, card, words }
        enum TafKeys: String, CodingKey { case id }
        /// Read leniently: one the app can't read is left out, never Home with it.
        init(from decoder: Decoder) throws {
            guard let c = try? decoder.container(keyedBy: CodingKeys.self) else { return }
            run = ((try? c.decodeIfPresent(String.self, forKey: .run)) ?? nil) ?? ""
            session = ((try? c.decodeIfPresent(String.self, forKey: .session)) ?? nil) ?? ""
            card = ((try? c.decodeIfPresent(String.self, forKey: .card)) ?? nil) ?? ""
            if let t = try? c.nestedContainer(keyedBy: TafKeys.self, forKey: .taf) {
                taf = ((try? t.decodeIfPresent(String.self, forKey: .id)) ?? nil) ?? ""
            }
            words = ((try? c.decodeIfPresent(Words.self, forKey: .words)) ?? nil) ?? Words()
        }
    }

    /// Home's `replies_waiting` as Needs you draws it: only rows it can open, one per run, in tafs cloud's order (oldest
    /// first). A value that isn't a list is none, never Home with it.
    struct RepliesWaiting: Decodable, Equatable {
        var items: [ReplyWaiting] = []
        init(items: [ReplyWaiting] = []) { self.items = items }
        init(from decoder: Decoder) throws {
            let all = (try? decoder.singleValueContainer().decode([ReplyWaiting].self)) ?? []
            var runs = Set<String>()
            items = all.filter { row in
                guard row.usable, !runs.contains(row.run) else { return false }
                runs.insert(row.run)
                return true
            }
        }
    }
}
