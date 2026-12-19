import Foundation

/// A door's cases (docs/doors.md, "Cases"): one per mail thread, served the same way to every app. The app draws what tafs
/// cloud sends and decides nothing itself: the case's status, its messages, the taf's proposal and its reason, and the only
/// buttons it may draw (`actions`), each with its words. Kept only where tafs cloud keeps cases; elsewhere the list is
/// empty and the doors read's held replies and knocks work as before.
extension TafsCloud {
    struct DoorCase: Decodable, Equatable, Identifiable {
        let id: String
        let door: String
        var app: String? = nil
        /// The door's name, in tafs cloud's words ("Email").
        var label: String? = nil
        /// Who wrote, as the door has them, and their name as it reads.
        let from: String
        var name: String? = nil
        var subject: String? = nil
        /// tafs cloud's line for how long the thread has waited ("Since 24 Oct"), drawn as served.
        var sinceLine: String? = nil
        /// `waiting_on_you`, `working`, `handled`, `waiting_on_them` or `closed`: tafs cloud's, never worked out here.
        let status: String
        var proposal: Proposal? = nil
        var closed: Closed? = nil
        let at: String
        var messages: [Message] = []
        /// The only buttons a case's screen draws, in this order, each in tafs cloud's words.
        var actions: [Action] = []

        enum CodingKeys: String, CodingKey {
            case id, door, app, label, from, name, subject, sinceLine = "since_line", status, proposal, closed, at, messages, actions
        }

        init(id: String, door: String, from: String, status: String, at: String) {
            self.id = id; self.door = door; self.from = from; self.status = status; self.at = at
        }

        /// As tafs cloud serves one case: a list it leaves out is empty, never a failed read.
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            door = try c.decode(String.self, forKey: .door)
            app = try c.decodeIfPresent(String.self, forKey: .app)
            label = try c.decodeIfPresent(String.self, forKey: .label)
            from = try c.decode(String.self, forKey: .from)
            name = try c.decodeIfPresent(String.self, forKey: .name)
            subject = try c.decodeIfPresent(String.self, forKey: .subject)
            sinceLine = TafsCloud.DoorCase.served((try? c.decodeIfPresent(String.self, forKey: .sinceLine)) ?? nil)
            status = try c.decode(String.self, forKey: .status)
            proposal = try c.decodeIfPresent(Proposal.self, forKey: .proposal)
            closed = try c.decodeIfPresent(Closed.self, forKey: .closed)
            at = try c.decode(String.self, forKey: .at)
            messages = try c.decodeIfPresent([Message].self, forKey: .messages) ?? []
            actions = try c.decodeIfPresent([Action].self, forKey: .actions) ?? []
        }

        /// Who wrote, as the screen names them: their name, else how the door has them.
        var who: String { name.flatMap { $0.isEmpty ? nil : $0 } ?? from }

        /// The buttons this case draws, in tafs cloud's order: only ones this build can take, each with a label; a signed one
        /// only with tafs cloud's prompt words (nothing is signed under the app's own); Edit only beside Send (as Android).
        var drawnActions: [Action] {
            // Blank includes words that draw nothing (`KIFFMapping.showsNothing`): nothing is signed under a prompt that shows none.
            let blank = { (s: String?) in KIFFMapping.showsNothing(s ?? "") }
            let shown = actions.filter { TafsCloud.caseActionsKnown.contains($0.id) && !blank($0.label) && (!$0.isSigned || !blank($0.prompt)) }
            return shown.filter { $0.id != "edit" || shown.contains { $0.id == "send" } }
        }

        /// How the case was closed (`close` or `archive`), when, and until when Undo brings it back.
        struct Closed: Decodable, Equatable {
            let at: String
            let how: String
            var undoUntil: String? = nil
            enum CodingKeys: String, CodingKey { case at, how, undoUntil = "undo_until" }
        }

        struct Proposal: Decodable, Equatable {
            /// `draft`, `needs_you` or `archive`.
            let kind: String
            var reason: Reason? = nil
            var draft: Draft? = nil
            /// Why the taf couldn't answer (`no_app`, …), in tafs cloud's word, and what it needs.
            var cantDo: String? = nil
            var needs: [String]? = nil
            /// Why a held draft was held (a link off the door's list, another address, an app named), in tafs cloud's words,
            /// read as a held reply's are: anything that isn't a list of lines with words is drawn as the unread line, above Send.
            var concernList: ConcernList? = nil
            enum CodingKeys: String, CodingKey { case kind, reason, draft, cantDo = "cant_do", needs, concernList = "concerns" }
            var concerns: [String] { concernList?.lines ?? [] }
            var concernsUnread: Bool { concernList?.unread ?? false }
        }

        /// A served line as drawn: trimmed, with no direction marks, and controls as spaces; nil when nothing is left.
        static func served(_ text: String?) -> String? {
            guard let text else { return nil }
            var kept = String.UnicodeScalarView()
            for scalar in Words.withoutDirection(text).unicodeScalars {
                kept.append(scalar.properties.generalCategory == .control ? " " : scalar)
            }
            let line = String(kept).trimmingCharacters(in: .whitespacesAndNewlines)
            return line.isEmpty ? nil : line
        }

        /// The taf's one line for the owner, labelled as the taf's ("Note from Refunds"), plain text. It decides nothing.
        struct Reason: Decodable, Equatable {
            var by: String? = nil
            let label: String
            let text: String
            /// tafs cloud's heading for it ("Note from Refunds · not sent to Ben"), and its short form for a narrow screen
            /// ("Note from Refunds · not sent"), which a phone draws first.
            var line: String? = nil
            var shortLine: String? = nil
            enum CodingKeys: String, CodingKey { case by, label, text, line, shortLine = "short_line" }
            /// The heading a phone draws: the short line, else the line, else the label.
            var heading: String { TafsCloud.DoorCase.served(shortLine) ?? TafsCloud.DoorCase.served(line) ?? label }
            /// Drawn only as the taf's, with a label and a text that aren't blank, as every app draws it (`reasonShown`).
            var shown: Bool {
                by == "taf" && !label.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                    && !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            }
        }

        /// The taf's held reply: to the thread's sender only, with tafs cloud's hash of its exact text.
        struct Draft: Decodable, Equatable {
            let to: String
            var name: String? = nil
            let subject: String
            let text: String
            let textSHA256: String
            /// tafs cloud's line for where it would go ("To Cara · by email · not sent yet"), and its short form ("Not sent
            /// yet"), which a phone draws first.
            var line: String? = nil
            var shortLine: String? = nil
            enum CodingKeys: String, CodingKey { case to, name, subject, text, textSHA256 = "text_sha256", line, shortLine = "short_line" }
            /// The line a phone draws over the draft: the short line, else the line; nil for none.
            var heading: String? { TafsCloud.DoorCase.served(shortLine) ?? TafsCloud.DoorCase.served(line) }
            /// The text drawn here is the text tafs cloud holds: this device's hash of it equals `text_sha256`. Only then is
            /// Send of the draft as drawn offered and signed (`drawnAsServed`, as the other apps).
            var drawnAsServed: Bool { TafsCloud.textSHA256(text) == textSHA256 }
        }

        /// One message on the thread. A message in has its own id; a reply sent has none, so the screen keys them by place.
        struct Message: Decodable, Equatable {
            var id: String? = nil
            /// `in` (the writer's) or `out` (a reply sent).
            let dir: String
            let from: String
            var name: String? = nil
            var to: String? = nil
            var subject: String? = nil
            var text: String? = nil
            var attachments: Int? = nil
            /// The attachments by name only, as tafs cloud keeps them; none means only the count is drawn.
            var attachmentNames: [String]? = nil
            /// The door's sender check: `pass` when it proved who wrote.
            var proof: String? = nil
            /// A reply's sender: `taf` (sent on its own) or `owner`.
            var by: String? = nil
            let at: String
            var run: String? = nil
            /// For a reply sent, tafs cloud's words for whose it was ("Sent by Refunds", "Sent by a person").
            var byLine: String? = nil
            enum CodingKeys: String, CodingKey {
                case id, dir, from, name, to, subject, text, attachments, attachmentNames = "attachment_names", proof, by, at, run
                case byLine = "by_line"
            }
        }

        /// One button: its id (what's sent), its words, and for `send` and `reply_myself` that it's signed, with the
        /// words the fingerprint prompt shows.
        struct Action: Decodable, Equatable, Identifiable {
            let id: String
            let label: String
            var signed: Bool? = nil
            var prompt: String? = nil
            /// Signed when tafs cloud marks it, and always for Send and Reply myself, whatever the mark says: a send never
            /// goes unsigned (as Android and Linux read it).
            var isSigned: Bool { signed == true || id == "send" || id == "reply_myself" }
        }
    }

    /// The actions this build can take: anything tafs cloud offers later isn't drawn, never guessed at (as Android).
    nonisolated static let caseActionsKnown: Set<String> = ["send", "edit", "reply_myself", "close", "archive", "keep", "undo", "pair", "do_it", "connect_app"]

    /// Send's body: the draft as drawn (its hash only, and only when this device's hash of the text is tafs cloud's), or the
    /// owner's edit of it (the text and its own hash). Nil means nothing is signed: the case is read again.
    nonisolated static func sendBody(_ draft: DoorCase.Draft, edited: String?) -> Data? {
        guard let edited, edited != draft.text else { return sendDraftBody(draft) }
        return caseActionBody(action: "send", text: edited, textSHA256: textSHA256(edited))
    }

    /// The list, read whole: a case that doesn't read fails the read, so the screen keeps its last list and says it wasn't
    /// read, never drops a case waiting on the owner without a sign (as Android and Linux read it).
    struct DoorCases: Decodable, Equatable {
        var cases: [DoorCaseRow] = []
        enum CodingKeys: String, CodingKey { case cases }
        init(from decoder: Decoder) throws {
            cases = try decoder.container(keyedBy: CodingKeys.self).decodeIfPresent([DoorCaseRow].self, forKey: .cases) ?? []
        }
    }

    /// One row of the list, as tafs cloud serves it: the case's head, with its proposal's kind only and its messages
    /// counted. Its thread is read by `doorCase`.
    struct DoorCaseRow: Decodable, Equatable, Identifiable {
        let id: String
        let door: String
        var app: String? = nil
        var label: String? = nil
        let from: String
        var name: String? = nil
        var subject: String? = nil
        /// tafs cloud's line for how long the thread has waited ("Since 24 Oct"), drawn as served.
        var sinceLine: String? = nil
        let status: String
        /// The proposal's kind: `draft`, `needs_you` or `archive`.
        var proposal: String? = nil
        var closed: DoorCase.Closed? = nil
        let at: String
        /// How many messages the thread has.
        var messages: Int = 0
        var actions: [DoorCase.Action] = []

        enum CodingKeys: String, CodingKey {
            case id, door, app, label, from, name, subject, sinceLine = "since_line", status, proposal, closed, at, messages, actions
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            door = try c.decode(String.self, forKey: .door)
            app = try c.decodeIfPresent(String.self, forKey: .app)
            label = try c.decodeIfPresent(String.self, forKey: .label)
            from = try c.decode(String.self, forKey: .from)
            name = try c.decodeIfPresent(String.self, forKey: .name)
            subject = try c.decodeIfPresent(String.self, forKey: .subject)
            sinceLine = TafsCloud.DoorCase.served((try? c.decodeIfPresent(String.self, forKey: .sinceLine)) ?? nil)
            status = try c.decode(String.self, forKey: .status)
            proposal = try c.decodeIfPresent(String.self, forKey: .proposal)
            closed = try c.decodeIfPresent(DoorCase.Closed.self, forKey: .closed)
            at = try c.decode(String.self, forKey: .at)
            messages = try c.decodeIfPresent(Int.self, forKey: .messages) ?? 0
            actions = try c.decodeIfPresent([DoorCase.Action].self, forKey: .actions) ?? []
        }

        var who: String { name.flatMap { $0.isEmpty ? nil : $0 } ?? from }
    }

    func casesPath(_ taf: String) -> String { "/v1/tafs/\(escaped(taf))/cases" }
    func casePath(_ taf: String, case id: String) -> String { casesPath(taf) + "/\(escaped(id))" }
    func caseActionsPath(_ taf: String, case id: String) -> String { casePath(taf, case: id) + "/actions" }

    /// The taf's cases, waiting on the owner first, as tafs cloud orders them.
    func cases(_ taf: String) async throws -> [DoorCaseRow] {
        let list: DoorCases = try await send("GET", casesPath(taf))
        return list.cases
    }

    /// One case with its messages and the taf's proposal, served bare (the contract file's `answer.case` is the file's own
    /// wrapping, not the route's).
    func doorCase(_ taf: String, case id: String) async throws -> DoorCase {
        try await send("GET", casePath(taf, case: id))
    }

    /// An action's body, the exact bytes sent (and, for a signed one, signed): the action, for Send or Reply myself the text
    /// and the hash of its exact UTF-8 bytes (Send with the draft as drawn names only its hash), and for Do it what the
    /// owner says to do (`say`).
    /// Send of the draft as drawn: its body only when the draft is drawn as served, nil otherwise, so nothing is signed.
    nonisolated static func sendDraftBody(_ draft: DoorCase.Draft) -> Data? {
        draft.drawnAsServed ? caseActionBody(action: "send", textSHA256: draft.textSHA256) : nil
    }

    nonisolated static func caseActionBody(action: String, text: String? = nil, textSHA256 hash: String? = nil, say: String? = nil) -> Data {
        var fields: [(String, String)] = [("action", action)]
        if let text { fields.append(("text", text)) }
        if let hash { fields.append(("text_sha256", hash)) }
        if let say { fields.append(("say", say)) }
        return signedBody(fields)
    }

    /// Takes one of the case's actions. `signature` is the `KIFF-Device-Signature` over `POST`, the path and the body's
    /// bytes, and only the signed actions carry one. An action the case doesn't offer now is 409 `action_not_offered`.
    func takeCaseAction(_ taf: String, case id: String, body: Data, signature: String?) async throws {
        _ = try await sendData("POST", caseActionsPath(taf, case: id), body: KIFFClient.RawJSON(data: body),
                               headers: signature.map { ["KIFF-Device-Signature": $0] } ?? [:])
    }
}
