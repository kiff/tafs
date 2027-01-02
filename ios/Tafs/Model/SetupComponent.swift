import Foundation

/// One thing Setup shows in its chat (contract 1 on kiff/agents#91): its plan, a notice,
/// a question, an approval, a vendor sign-in or the hand-over. A component grants
/// nothing: an approval names planque's grant and KIFF's draft, which the app reads from
/// those services and the phone signs there.
struct SetupComponent: Decodable, Equatable {
    enum Kind: String, Decodable {
        case steps, notice, confirm, questions, approval, signIn = "sign_in", result, knob, drive, door, appEvent = "app_event"
        /// Coach handing the person's words to one taf (`ask_taf {taf_id, text}`): it opens that taf's chat with them in its box,
        /// and sends nothing. It waits on nobody.
        case askTaf = "ask_taf"
        /// A kind this app doesn't draw (a newer tafs cloud's): kept, so the chat says to open it elsewhere, never left
        /// out in silence (as Android's `UnknownCard`). Its raw value is never one tafs cloud serves.
        case other = "_other"
        init(from decoder: Decoder) throws {
            let raw = try decoder.singleValueContainer().decode(String.self)
            self = raw == Kind.other.rawValue ? .other : (Kind(rawValue: raw) ?? .other)
        }
    }

    /// When the card's ask ends (`expires`), for a card this app can't draw: its answer-by time. Read apart, so a time
    /// that doesn't read is none, never a card left out.
    struct ServedTime: Decodable, Equatable {
        let date: Date?
        init(from decoder: Decoder) throws {
            let raw = try? decoder.singleValueContainer().decode(String.self)
            let full = ISO8601DateFormatter()
            full.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            date = raw.flatMap { full.date(from: $0) ?? ISO8601DateFormatter().date(from: $0) }
        }
    }

    struct Step: Decodable, Equatable, Hashable {
        /// pending, active, done, failed or skipped.
        let label: String
        let status: String
    }

    struct Option: Decodable, Equatable, Hashable {
        let value: String
        let label: String
    }

    /// One of several questions an agent asks at once (kiff/tafs#138, item 57): every word is
    /// the agent's. The app adds the owner's own answer and "Chat about this" to every card.
    struct Question: Decodable, Equatable, Hashable {
        struct Choice: Decodable, Equatable, Hashable {
            let value: String
            let label: String
            var description: String?
        }
        let id: String
        let text: String
        let options: [Choice]
        /// Several may be picked.
        var multi: Bool?
        var note: String?

        init(id: String, text: String, options: [Choice], multi: Bool? = nil, note: String? = nil) {
            (self.id, self.text, self.options, self.multi, self.note) = (id, text, options, multi, note)
        }

        enum CodingKeys: String, CodingKey { case id, text, options, multi, note }

        // A question with no choice (what only its person can type) may come with `options` empty, null or left out: each
        // is no choice, and its box stands open. Choices of another shape still fail, as before.
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            text = try c.decode(String.self, forKey: .text)
            options = try c.decodeIfPresent([Choice].self, forKey: .options) ?? []
            multi = try c.decodeIfPresent(Bool.self, forKey: .multi)
            note = try c.decodeIfPresent(String.self, forKey: .note)
        }
    }

    struct Taf: Decodable, Equatable {
        let agent: String
        let name: String
        /// One of tafs' jobs (refunds, chargebacks, …): what the taf does.
        let job: String?
        /// The taf's KIFF draft, the one the owner confirmed: its key is claimed from it. For
        /// an improvement, the draft revising its Cards, confirmed only at the switch.
        let draft: String?
        /// The tafs id of the taf this is the next version of (kiff/tafs#107): an
        /// improvement, never a new taf.
        var improves: String?
        /// What changed, in the owner's language (an improvement).
        var note: String?
        /// The task to try the new version with, in the owner's words (kiff/tafs#247): its
        /// trial shows it.
        var `try`: String?
        /// The taf's full new instructions from the owner; nil keeps them (an improvement).
        var notes: String?
        /// Its tools can't find its work by themselves (kiff/tafs#138): it works from its chat.
        var unscheduled: Bool?
    }

    let type: Kind
    let id: String
    let title: String?
    let text: String?
    /// info, success, warning or error.
    let tone: String?
    let steps: [Step]?
    let options: [Option]?
    /// A questions card's questions (item 57).
    var questions: [Question]? = nil
    /// planque's grant id.
    let grant: String?
    /// KIFF's agent draft id: the taf's Cards.
    let draft: String?
    /// The vendor's host, such as mcp.stripe.com.
    let service: String?
    let taf: Taf?
    let tools: [String]?
    /// The card's own button words and note, in the owner's language, as Setup wrote
    /// them (kiff/tafs#75, kiff/agents#112). Only a sign-in and the hand-over carry them;
    /// an approval never does, since the owner's tap grants. The app's English is the
    /// fallback.
    let yes: String?
    let no: String?
    let note: String?
    /// A dial card's version (Coach's `taf_dial`): its words are the knob's `draft`.
    var version: Int? = nil
    /// The tafs cloud id of the taf a dial card, a door card or an app event card is for.
    var tafID: String? = nil
    /// An app event card's stop on the live dial (`trg_event_N`, as the knob's `waits_on_owner` names it): the card is
    /// drawn from that stop, read from the taf's knob, and carries no words of Coach's.
    var trigger: String? = nil
    /// A door card's draft (Coach's `taf_door_api`), read from tafs cloud by this id: the card carries no words of Coach's.
    var draftID: String? = nil
    /// On a taf with no app's approval (a `draft`, no `grant`), the version of KIFF's draft that tafs cloud read when it
    /// gave the card its words (`draft_version`, docs/api.md): what Approve sends as `shown_draft`, so a draft changed
    /// since is read again, never approved under the old card's words.
    var draftVersion: String? = nil
    /// The run pauses on this card: `owner` (the owner's answer) or `service` (a service's). None: the run
    /// goes on past it (kiff/agents' cards from before this say nothing, and the card's type decides).
    var waits: String? = nil
    /// On an approval whose connection is already connected, tafs cloud's mark
    /// (docs/secure-connection.md): the card draws only its words ("Qonto is connected (read
    /// only)") and Its Card, never the connection's text again.
    var connection: Connection? = nil

    struct Connection: Codable, Hashable {
        var done: Bool?
        var words: String?
        /// tafs cloud's line, when it says the connection is done and gives words for it.
        var doneWords: String? {
            guard done == true, let words, !KIFFMapping.showsNothing(words) else { return nil }
            return words
        }
    }

    /// On an approval, tafs cloud's mark of what its fingerprint covers (docs/secure-connection.md),
    /// set from the same decision as the step it then asks: the phone learns the step only after the
    /// tap, so it can't tell by itself. None from a tafs cloud before it: the card draws as before.
    var signs: Signs? = nil

    struct Signs: Decodable, Hashable {
        /// The taf's Card is in this fingerprint. None when tafs cloud didn't say.
        var card: Bool?
        /// The Card section's heading when it isn't: "Its Card: you approve it next".
        var words: String?
        /// Whether Approve is a tap inside an open approval window (`"tap"`) or always the
        /// fingerprint (`"fingerprint"`), as tafs cloud decides it (`signs.takes`, docs/chat.md).
        /// None when tafs cloud didn't say: the card then promises no tap.
        var takes: String?
        enum CodingKeys: String, CodingKey { case card, words, takes }
        init(card: Bool?, words: String? = nil, takes: String? = nil) { self.card = card; self.words = words; self.takes = takes }
        /// Read leniently: a field of another shape is none, never the card unread.
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            card = try? c.decodeIfPresent(Bool.self, forKey: .card)
            words = (try? c.decodeIfPresent(String.self, forKey: .words))?.flatMap { KIFFMapping.showsNothing($0) ? nil : $0 }
            takes = try? c.decodeIfPresent(String.self, forKey: .takes)
        }
        /// The Card isn't signed by this approval: it comes next.
        var cardNext: Bool { card == false }
        /// Approve is a tap inside an open approval window: only then may a card say the window holds.
        var tap: Bool { takes == "tap" }
    }

    /// tafs cloud's mark that the app's sign-in can't be narrowed to the job (`wider: {words}`, docs/chat.md): its
    /// words, in the reader's language, drawn above the card's buttons, so no card stands under a line that says
    /// the sign-in changes nothing. None from a tafs cloud that doesn't say, or one of another shape.
    var wider: Wider? = nil
    /// On a confirm, the id of the rules notice it agrees to (`agrees`, docs/coach.md "The rules the owner agreed"). Its
    /// Agree is offered only under that notice (`SetupThread.mayAgree`), so the owner never agrees to rules they weren't
    /// shown.
    var agrees: String? = nil
    /// On a confirm that asks for an Agree, tafs cloud's verdict on whether it takes that Agree (`agreeable`, docs/coach.md):
    /// the same check the Agree meets. Read leniently (`ServedFlag`): a value that isn't a Boolean never leaves the card
    /// unread. Agree is offered only where it's `true` (`SetupThread.mayAgree`).
    var agreeableFlag: ServedFlag? = nil
    var agreeable: Bool? { agreeableFlag?.value }
    /// On a rules notice, how many rules tafs cloud listed (`rules`, tafs cloud's, never drawn): nil when it sent none, or
    /// none that reads as a list. An Agree under it stands only when its text has a row for each (`SetupThread.mayAgree`).
    var rules: RuleCount? = nil
    /// On a rules notice, KIFF's own words for the Cards its rules make (the seat, docs/coach.md "The rules the owner
    /// agreed"): KIFF's preview of the built Cards, each with its `lines`, under `card_title`. These rows, never Coach's
    /// `text` (now only the lead-in), are what's drawn under the rules and what an Agree stands on.
    var noticeCards: [NoticeCard]? = nil
    var cardTitle: String? = nil
    /// KIFF couldn't word the notice's Cards: nothing is drawn as agreed, and no Agree is offered under it.
    var linesError: String? = nil
    /// The digest of the rows drawn, as tafs cloud serves it: an Agree carries it, and tafs cloud builds the rows again at
    /// the tap, refusing an Agree over rows that changed (409 `rows_changed`) or none (409 `rows_none`).
    var rowsDigest: String? = nil
    /// When the card's ask ends, as tafs cloud serves it; read for a card this app can't draw (`Kind.other`).
    var expiresField: ServedTime? = nil
    var expires: Date? { expiresField?.date }

    /// A rules list read only for its length: a value that isn't a list counts as no list, so the notice still draws.
    struct RuleCount: Decodable, Hashable {
        let count: Int?
        /// Each rule's heading (`title`), in order: the rows KIFF words for its Cards are drawn under it. Nil where a rule
        /// has none that reads.
        let titles: [String?]
        init(from decoder: Decoder) throws {
            struct Rule: Decodable { let title: String? }
            let list = try? decoder.singleValueContainer().decode([Lenient<Rule>].self)
            count = list?.count
            // Drawn as served words are (`TafsCloud.Handling.shown`): direction marks and characters that draw nothing out.
            titles = (list ?? []).map { $0.value?.title.flatMap(TafsCloud.Handling.shown) }
        }
    }

    /// One element of a list read on its own: one that doesn't read is nil, never the list unread.
    struct Lenient<T: Decodable>: Decodable {
        let value: T?
        init(from decoder: Decoder) throws { value = try? T(from: decoder) }
    }

    /// A Card on a rules notice, as KIFF's preview words it (`lines`), and the rule it sits under (`rule`, an index into
    /// the notice's `rules`; none for a Card under no rule).
    /// A Boolean tafs cloud serves, read leniently: anything that isn't one is none.
    struct ServedFlag: Decodable, Hashable {
        let value: Bool?
        init(_ value: Bool?) { self.value = value }
        init(from decoder: Decoder) throws { value = try? decoder.singleValueContainer().decode(Bool.self) }
    }

    struct NoticeCard: Decodable, Hashable {
        var lines: [String]?
        var rule: Int?
        /// KIFF's lines as served words are drawn (`TafsCloud.Handling.shown`): direction marks and every character that
        /// draws nothing dropped, a control a space; a line with nothing left is dropped.
        var kiffShown: [String] {
            (lines ?? []).compactMap(TafsCloud.Handling.shown)
        }
    }

    /// A rules notice's rows as drawn: each rule's heading with KIFF's rows for its Cards, in the rules' order, then the
    /// Cards under no rule (or a rule the notice lacks), with no heading. Every Card served is drawn once.
    struct RuleRows: Hashable {
        let title: String?
        let rows: [[String]]
    }

    struct Wider: Decodable, Hashable {
        var words: String?
        enum CodingKeys: String, CodingKey { case words }
        init(words: String?) { self.words = words }
        /// Read leniently: a mark of another shape is no mark, never the card unread.
        init(from decoder: Decoder) throws {
            guard let c = try? decoder.container(keyedBy: CodingKeys.self) else { words = nil; return }
            words = (try? c.decodeIfPresent(String.self, forKey: .words))?.flatMap { KIFFMapping.showsNothing($0) ? nil : $0 }
        }
    }

    /// The wider line's words, when tafs cloud sent some.
    var widerWords: String? { wider?.words }

    /// KIFF's approval-window words ("No fingerprint for the next 4 minutes") for this card: only
    /// when tafs cloud marks its Approve a tap (`signs.takes: "tap"`), never over one that takes the
    /// fingerprint or says nothing of it (as Android's `windowWordsFor`, Android 1.27.9).
    func windowWords(_ held: String?) -> String? {
        signs?.tap == true ? held : nil
    }

    enum CodingKeys: String, CodingKey {
        case type, id, title, text, tone, steps, options, questions, grant, draft, service, taf, tools, yes, no, note, version, waits, connection, signs, wider, agrees, rules, trigger
        case noticeCards = "cards", cardTitle = "card_title", linesError = "lines_error", rowsDigest = "rows_digest"
        case agreeableFlag = "agreeable"
        case tafID = "taf_id", draftID = "draft_id", draftVersion = "draft_version", expiresField = "expires"
    }

    /// A rules notice's rows the owner agrees to: each of KIFF's Cards with its own lines, grouped under its rule. Nil,
    /// and no Agree, when KIFF sent no Cards, couldn't word them (`lines_error`), left any Card without a line, or tafs
    /// cloud served no digest of them to agree to (`rows_digest`), as Android's.
    var agreeableRows: [RuleRows]? {
        // A rules list read, as tafs cloud serves rows only over one: rows with no rules aren't a rules notice's.
        guard type == .notice, linesError == nil, rowsDigest?.isEmpty == false, rules?.count != nil, let cards = noticeCards, !cards.isEmpty,
              !cards.contains(where: { $0.kiffShown.isEmpty }) else { return nil }
        let titles = rules?.titles ?? []
        var groups = titles.indices.compactMap { i -> RuleRows? in
            let rows = cards.filter { $0.rule == i }.map(\.kiffShown)
            return rows.isEmpty ? nil : RuleRows(title: titles[i], rows: rows)
        }
        let loose = cards.filter { $0.rule.map { !titles.indices.contains($0) } ?? true }.map(\.kiffShown)
        if !loose.isEmpty { groups.append(RuleRows(title: nil, rows: loose)) }
        return groups
    }

    /// An approval for a taf with no app (docs/api.md): it names KIFF's draft and no grant, so nothing of planque's
    /// says what it approves. As Android's `isNoAppCard`.
    var isNoApp: Bool {
        type == .approval && (grant ?? "").trimmingCharacters(in: .whitespaces).isEmpty
            && !(draft ?? "").trimmingCharacters(in: .whitespaces).isEmpty
    }

    /// What a no-app approval says it approves, as tafs cloud checked it: its `title` ("Set up …") and `text`, only
    /// on its mark that this fingerprint signs the draft (`signs.card: true`) and with the draft's version it read.
    /// tafs cloud drops any other words a card came with, and the phone draws only these, with no direction
    /// character. None, and the card offers no Approve: no words drawn, no signature.
    struct NoAppWords: Equatable {
        let title: String
        /// None on a card whose words are KIFF's lines for its Cards alone (a phone line): those are what's drawn and read.
        let text: String?
        let draftVersion: String
    }

    /// The words a no-app card may be approved under: tafs cloud's checked words, and the phone's own read of KIFF's draft
    /// agreeing with them, unsigned, at the very version the words were read at (`draft_version`), holding no Card, or Cards
    /// whose lines KIFF sent and this phone draws whole (`category_lines`, read whole or not at all: `mayDo`), as any other
    /// Card is drawn. Two sources, so what the fingerprint approves with no app is never vouched for by tafs cloud alone.
    /// A card with no text of tafs cloud's is approved only over KIFF's lines. None, and no Approve.
    func noAppApprovable(draft: KIFFClient.AgentDraft?) -> NoAppWords? {
        guard let words = noAppWords, let draft, draft.id == self.draft, !draft.signed,
              draft.version == words.draftVersion, Self.cardsRefusal(draft) == nil,
              // A job signed with it that KIFF's title can't carry here: nothing signed unread.
              !draft.jobUnshown else { return nil }
        // No text: only Cards in KIFF's lines say what's approved. With no Card, the lines sign nothing.
        if words.text == nil && !Self.cardsInLines(draft) { return nil }
        // tafs cloud's text is said of a draft with no Card: beside Cards it isn't so, and nothing is approved over it.
        if words.text != nil && !(draft.cards ?? []).isEmpty { return nil }
        return words
    }

    /// KIFF's lines for a no-app draft's Cards, read whole (`mayDo`), or nil when there are none to draw.
    static func lines(_ draft: KIFFClient.AgentDraft) -> KIFFClient.AgentDraft.MayDoLines? {
        guard let lines = draft.mayDo, !lines.lines.isEmpty else { return nil }
        return lines
    }

    /// Whether the draft holds Cards and KIFF's lines for them, read whole: what a card with no text of tafs cloud's is read
    /// and approved by.
    static func cardsInLines(_ draft: KIFFClient.AgentDraft) -> Bool {
        lines(draft) != nil && !(draft.cards ?? []).isEmpty
    }

    /// Whether a Card, as KIFF sent it, names a subject other than the draft's own agent: its `subject`, or any of its
    /// `subjects`. Anything there that isn't the agent's id counts as another's, and so does a `subjects` that isn't a list.
    static func forAnother(_ card: JSONValue, agent: String) -> Bool {
        guard case .object(let fields) = card else { return false }
        if let one = fields["subject"], one != .null, one != .string(agent) { return true }
        if let many = fields["subjects"], many != .null {
            // A list of ids, or it can't be read, and is refused as another's.
            guard case .array(let list) = many else { return true }
            if list.contains(where: { $0 != .string(agent) }) { return true }
        }
        return false
    }

    /// Which check refuses a no-app draft's Cards, by name, or nil when it holds no Card, or Cards with KIFF's lines for them
    /// read whole. For the diagnostics line (`notDrawnWhy`), never a word of the Cards.
    static func cardsRefusal(_ draft: KIFFClient.AgentDraft) -> String? {
        guard let cards = draft.cards else { return "no_cards" }
        let raw = draft.rawCards ?? []
        if cards.isEmpty && raw.isEmpty { return nil }
        guard cards.count == raw.count else { return "cards_read_differently" }
        // KIFF's lines don't say whose Card it is, so a Card for anyone but the draft's own agent is refused here, as a
        // computer refuses it.
        if !cards.isEmpty && draft.agentID.trimmingCharacters(in: .whitespaces).isEmpty { return "no_agent" }
        if raw.contains(where: { forAnother($0, agent: draft.agentID) }) { return "subject" }
        // Cards: only with KIFF's lines for them, each in a group this phone draws, as any Card it signs.
        return lines(draft) == nil ? "lines_not_drawn" : nil
    }

    /// A no-app card tafs cloud read and marked as nothing this fingerprint can sign: `signs` sent, `card` false, and no
    /// checked words. It can't be drawn as it is, so it says so at once, never "Reading…"; reading Coach's chat again still
    /// draws it if tafs cloud names its grant or its words later. As Android's `unsignableNoAppCard`.
    var unsignableNoApp: Bool { isNoApp && signs?.card == false && noAppWords == nil }

    /// What the card says when it's `unsignableNoApp`: tafs cloud's words for it when it sends some, else none.
    var unsignableWords: String? {
        guard unsignableNoApp, let words = signs?.words else { return nil }
        let v = KIFFMapping.shownText(words)
        return v.isEmpty ? nil : v
    }

    /// Why an open approval card can't be drawn yet, for the diagnostics line: the case only, never an id or a word of the
    /// card. As Android's `notDrawnWhy`.
    func notDrawnWhy(listed grants: [String], draft: KIFFClient.AgentDraft? = nil) -> String {
        if unsignableNoApp { return "no-app card marked unsignable (draft, no grant, signs.card false)" }
        if isNoApp, let draft, let why = Self.cardsRefusal(draft) { return "no-app draft's Cards refused: \(why)" }
        if isNoApp { return "no-app card without its words yet" }
        guard let g = grant, !g.trimmingCharacters(in: .whitespaces).isEmpty else { return "card names no grant and no draft" }
        if !grants.contains(g) { return "card's grant not in planque's list (\(grants.count) listed)" }
        return "drawable"
    }

    var noAppWords: NoAppWords? {
        guard isNoApp, signs?.card == true else { return nil }
        func line(_ s: String?) -> String? {
            let v = KIFFMapping.shownText(s ?? "")
            return v.isEmpty ? nil : v
        }
        guard let title = line(title), let version = line(draftVersion) else { return nil }
        return NoAppWords(title: title, text: line(text), draftVersion: version)
    }

    /// Where a sign-in goes, as the app shows it: from the card's service, never from
    /// Setup's words (kiff/agents#112), so a label can't stand in for the destination.
    var destination: String { service ?? Words.Connect.theVendorsPage }
}

/// A component as the thread holds it: where it first appeared, its latest version
/// (showing an id again replaces it in place), and its answer once kiff/agents recorded one.
struct ShownComponent: Identifiable, Equatable {
    var id: String { component.id }
    let firstAt: Date
    let session: String
    let run: String
    var component: SetupComponent
    var answer: TafsCloud.CardAnswer? = nil
    /// tafs cloud's key for the card, unique in the thread (kiff/tafs#386).
    var key: String? = nil

    /// Which card it is: tafs cloud's key, else its conversation and id. Coach can use an id
    /// again, within a conversation and across them, so the phone never keys a card by its id
    /// alone; the id is what an answer is sent for.
    var ref: String { key ?? Self.ref(session, component.id) }

    static func ref(_ session: String, _ id: String) -> String { "\(session)#\(id)" }
}

extension SetupThread {
    /// Whether Coach's run handed its taf over and is done: the newest answered `result` card
    /// (in `session` when the live answer names one) has Coach's words after its answer in its
    /// session, and the owner wrote nothing since. The stream may stay open after that; the
    /// chat no longer shows Coach at work for it (kiff/tafs#476). The same as Android's.
    func handedOver(session: String?) -> Bool {
        let results = components.filter { $0.component.type == .result && $0.answer?.at != nil && (session == nil || $0.session == session) }
        guard let result = results.max(by: { $0.answer!.at! < $1.answer!.at! }), let answeredAt = result.answer?.at else { return false }
        guard messages.contains(where: { $0.from == .taf && $0.session == result.session && $0.at > answeredAt }) else { return false }
        return !messages.contains { $0.from == .owner && $0.at > answeredAt }
    }
}

/// Setup's thread: the messages, and the components where they first appeared.
struct SetupThread: Equatable {
    var messages: [TafsCloud.ChatMessage] = []
    var components: [ShownComponent] = []

    /// Whether a confirm may offer its options: one that agrees to a rules notice (`agrees`) only when the **newest** card
    /// with that id, shown at or before the confirm in the same conversation, is a notice that carries a `rules` list and
    /// has a non-blank row in its `text` (split on "\n", as tafs cloud splits it) for each rule, and at least one: the
    /// same check as tafs cloud's at Agree, so a lead-in row over two rules holds Agree back. Coach can show an id again, and tafs cloud judges the agreement against
    /// the newest notice with it, so an older one with words never stands in for a newer one without. Otherwise nothing is
    /// agreed blind: the card offers no Agree (`mayOffer`). A confirm that agrees to nothing is drawn as before. The same check as
    /// Android's and the Mac's; tafs cloud counts an `agree` only under a rules notice shown before it, so this is the
    /// second lock, the one the owner sees.
    /// The newest rules notice a confirm agrees to, shown at or before it in the same conversation: the one tafs cloud
    /// judges the agreement against. The thread's order breaks a tie in time: the later card is the newer.
    func notice(agreedBy confirm: ShownComponent) -> SetupComponent? {
        guard let id = confirm.component.agrees else { return nil }
        let newest = components.enumerated()
            .filter { $0.element.session == confirm.session && $0.element.component.id == id && $0.element.firstAt <= confirm.firstAt }
            .max { ($0.element.firstAt, $0.offset) < ($1.element.firstAt, $1.offset) }?.element
        guard let newest, newest.component.type == .notice else { return nil }
        return newest.component
    }

    func mayAgree(_ confirm: ShownComponent) -> Bool {
        guard confirm.component.agrees != nil else { return true }
        guard let notice = notice(agreedBy: confirm) else { return false }
        // KIFF's rows, once tafs cloud serves them (`cards`, or `lines_error` when KIFF couldn't word them): Agree stands
        // only on those. A notice served as before (no `cards`) keeps today's check, a row of its text for each rule.
        let drawn: Bool
        if notice.noticeCards != nil || notice.linesError != nil {
            drawn = notice.agreeableRows != nil
        } else {
            guard let rules = notice.rules?.count else { return false }
            // A row that draws nothing (`KIFFMapping.showsNothing`) isn't a row, so it never counts toward the rules.
            let rows = (notice.text ?? "").components(separatedBy: "\n").filter { !KIFFMapping.showsNothing($0) }
            drawn = rows.count >= max(rules, 1)
        }
        // tafs cloud's own verdict on this confirm (`agreeable`, served on every confirm that asks for an Agree): Agree
        // only where it says yes. A no, a value that isn't a Boolean, or none at all (tafs cloud couldn't judge it) offers
        // no Agree, whatever this phone drew, as on Android.
        return drawn && confirm.component.agreeable == true
    }

    /// Whether a confirm may offer one of its options: an `agree` only under its rules notice (it must name one in
    /// `agrees`, and `mayAgree` must hold), whatever else the confirm says, so no Agree is ever drawn over rules the owner
    /// wasn't shown. Any other option ("Change something") is always offered: it agrees to nothing, and it's how the owner
    /// gets out of a card whose rules didn't come through. The same as the Mac's.
    func mayOffer(_ option: String, on confirm: ShownComponent) -> Bool {
        if option == "agree" { return confirm.component.agrees != nil && mayAgree(confirm) }
        return true
    }

    /// Whether a confirm hides the Agree it offers (`mayOffer` says no): the card then says the rules didn't come through
    /// (`coach.rules_not_shown`) above the options that stay, with Try again, so a missing Agree is never left unexplained.
    func hidesAgree(_ confirm: ShownComponent) -> Bool {
        (confirm.component.options ?? []).contains { $0.value == "agree" } && !mayOffer("agree", on: confirm)
    }
    /// The session Setup is at work in now, as tafs cloud says (kiff/tafs#58); nil when idle.
    var working: String?
    /// How the tasks Coach handed tafs went, waiting for Coach's next turn (kiff/tafs#206).
    var coachLines: [TafsCloud.CoachLine] = []
    /// The drives that ended in the thread (docs/drive.md), each at its end.
    var drives: [TafsCloud.DriveRecap] = []
    /// The run Coach is at work in, as tafs cloud says: what a message written meanwhile goes to.
    var workingRun: String?
    /// What was written to Coach's latest run, as tafs cloud says (docs/chat.md): what it
    /// hasn't read, what tafs cloud holds for once it's done, and what a stopped run never read.
    var steering: TafsCloud.Steering?
    /// Coach's latest run ended without an answer (`failed`: the model unreachable or out of funds, `ai_unavailable`, or an
    /// uncoded `ERROR`): tafs cloud's words, Coach's chat's last line (`AppModel.setupRunFailedLine`). As a taf's thread's.
    var failed: TafsCloud.RunFailed?

    /// The plan, shown pinned above the thread rather than in it.
    var plan: ShownComponent? { components.last { $0.component.type == .steps } }

    /// The session the thread is in now: the latest one anything happened in.
    var session: String? {
        // A message on its way to tafs cloud has no session yet (kiff/tafs#82).
        let lastMessage = messages.last { $0.session != "pending" }.map { ($0.at, $0.session) }
        let lastShown = components.max { $0.firstAt < $1.firstAt }.map { ($0.firstAt, $0.session) }
        return [lastMessage, lastShown].compactMap { $0 }.max { $0.0 < $1.0 }?.1
    }

    /// The thread in order, the plan left out.
    enum Item: Identifiable, Equatable {
        case message(TafsCloud.ChatMessage)
        case component(ShownComponent)
        /// A drive's end: what Coach did in the app.
        case drive(TafsCloud.DriveRecap)
        var id: String {
            switch self {
            case .message(let m): return "m|" + m.id
            case .component(let c): return "c|" + c.ref
            case .drive(let d): return "d|" + d.id
            }
        }
        var at: Date {
            switch self {
            case .message(let m): return m.at
            case .component(let c): return c.firstAt
            case .drive(let d): return d.at
            }
        }
    }

    /// In order, as it happened, with one exception (kiff/tafs#58): a component that asks
    /// the owner to act comes after what Setup wrote with it, so its words lead to the
    /// card. That is Setup's messages in the same session after the component, up to the
    /// owner's next message. Once answered, it stays after the words that asked for it, and
    /// Coach's words after its answer come below it (kiff/tafs#423); an answer with no time,
    /// from a tafs cloud that doesn't say, puts it back at its own time.
    var items: [Item] {
        let placed: [(Item, Date)] = messages.map { (Item.message($0), $0.at) } +
            components.filter { $0.component.type != .steps }.map { c in (Item.component(c), placedAt(c)) } +
            drives.map { (Item.drive($0), $0.at) }
        let sorted = placed.enumerated().sorted { a, b in
            if a.element.1 != b.element.1 { return a.element.1 < b.element.1 }
            return a.offset < b.offset // a message before a component placed at its time
        }.map(\.element.0)
        // Each once, by id: the same message twice in a thread shows once.
        var seen = Set<String>()
        return sorted.filter { seen.insert($0.id).inserted }
    }

    private static let needsOwner: Set<SetupComponent.Kind> = [.confirm, .questions, .approval, .signIn, .drive]

    /// Whether the run waits on a card, as kiff/agents marks it (`waits`: owner or service, kiff/tafs#568). tafs cloud
    /// puts the mark on every card, one from before kiff/agents marked them too, so the app keeps no list of its own.
    static func waits(_ c: SetupComponent) -> Bool { !(c.waits ?? "").isEmpty }

    private func placedAt(_ c: ShownComponent) -> Date {
        guard Self.waits(c.component) else { return c.firstAt }
        if let answer = c.answer, answer.at == nil { return c.firstAt }
        // After what Coach wrote with it, up to the owner's next message; once answered, up to
        // its answer, so the words Coach wrote after the answer stay below it.
        let nextOwner = messages.first { $0.from == .owner && $0.at > c.firstAt }?.at ?? .distantFuture
        let end = min(nextOwner, c.answer?.at ?? .distantFuture)
        let after = messages.filter { $0.from == .taf && $0.session == c.session && $0.at >= c.firstAt && $0.at < end }
        return after.last?.at ?? c.firstAt
    }

    /// The owner's answer to a component (contract 1's "[<type> <id>] <answer>"): its
    /// component's type and id, and the answer.
    struct Answer: Equatable {
        let type: String
        let id: String
        let text: String
        /// kiff/agents' words for it, when the answer came as data (the card's `answer`):
        /// what the card shows, as recorded.
        var words: String? = nil
        /// A refused approval's line as tafs cloud words it for the owner (tafs#1640), drawn whole under the card.
        var refused: String? = nil

        init(type: String, id: String, text: String, words: String? = nil) {
            self.type = type
            self.id = id
            self.text = text
            self.words = words
        }

        init?(_ message: String) {
            guard message.hasPrefix("["), let close = message.firstIndex(of: "]") else { return nil }
            let head = message[message.index(after: message.startIndex)..<close].split(separator: " ", maxSplits: 1)
            guard head.count == 2, SetupComponent.Kind(rawValue: String(head[0])) != nil else { return nil }
            type = String(head[0])
            id = String(head[1])
            text = message[message.index(after: close)...].trimmingCharacters(in: .whitespaces)
        }

        var failed: Bool { text.hasPrefix("failed") }
        /// Why it failed, as the app wrote it after "failed: ".
        var why: String? {
            guard failed else { return nil }
            let rest = text.dropFirst("failed".count).drop { $0 == ":" || $0 == " " }
            return rest.isEmpty ? nil : String(rest)
        }
    }

    /// What tafs cloud recorded on a component's latest showing, whatever its state: a card the person wrote past (`wrote`)
    /// or Coach took back (`taken_back`) is closed though no answer of theirs is read from it.
    func recorded(_ id: String) -> TafsCloud.CardAnswer? { components.last { $0.component.id == id }?.answer }

    /// The owner's latest answer to a component, as the thread has it: the answer kiff/agents
    /// recorded on the card, else an answer sent the old way, as a message.
    func answer(to id: String) -> Answer? {
        let shown = components.last { $0.component.id == id }
        if let shown, let recorded = shown.answer, let a = Self.answer(recorded, to: shown.component) {
            return a
        }
        // An answer written before the card appeared was to an earlier card under its id
        // (kiff/tafs#387).
        let since = shown?.firstAt ?? .distantPast
        return messages.lazy.reversed().filter { $0.from == .owner && $0.at >= since }.compactMap { Answer($0.text) }.first { $0.id == id }
    }

    /// A card's recorded answer in the form the cards read (`text` as the old message carried
    /// it), from kiff/agents' words for it: a confirm's option by its label, an approval's or a
    /// sign-in's outcome, a questions card's answers as words. One that stopped waiting with no
    /// answer, or that the owner wrote past, is none: the owner's message is in the thread.
    /// An approval reads its outcome from tafs cloud's settled `answer`, in no language; its words
    /// are in the owner's, so they're read for an outcome only in tafs cloud's exact English.
    /// **Nothing reads as approved by default.**
    static func answer(_ recorded: TafsCloud.CardAnswer, to c: SetupComponent) -> Answer? {
        guard recorded.state == "answered" else { return nil }
        let words = recorded.words
        let failed = words.range(of: Self.didntGoThrough).map { "failed: " + words[$0.upperBound...] }
        let text: String
        switch c.type {
        case .confirm:
            text = c.options?.first { $0.label == words }?.value ?? words
        case .approval:
            if let stored = recorded.answer?.trimmingCharacters(in: .whitespaces), !stored.isEmpty {
                text = approval(stored: stored, words: words)
            } else {
                text = approval(words: words)
            }
        case .signIn:
            text = failed ?? (words == "Signed in" ? "signed in" : "not now")
        case .drive:
            // A drive card is approved only by its signed start; anything else said of it is a no.
            text = words.lowercased().hasPrefix("approved") ? "approved" : "declined"
        case .appEvent:
            // tafs cloud's settled answer, in no language; whether the event is approved is the live dial's, never this.
            text = recorded.answer?.trimmingCharacters(in: .whitespaces) == "approved" ? "approved" : "declined"
        default:
            text = words
        }
        // Why an approval or a sign-in didn't go through: the settled `answer` ("failed: …") is written for Coach ("Show the
        // rules again as a new notice…"), never for the owner (the owner's emulator pass, 21 Nov), so it's never the why.
        // A refused approval's `words` are tafs cloud's line for the owner, in the owner's language: built when the thread
        // is read, from the owner's own note only (tafs#1640), so they're drawn whole (`refused`), as Android draws `words`.
        // A sign-in's words aren't built so: it says only that it didn't go through.
        if c.type == .approval || c.type == .signIn, text.hasPrefix("failed") {
            var a = Answer(type: c.type.rawValue, id: c.id, text: "failed", words: words)
            let line = words.trimmingCharacters(in: .whitespacesAndNewlines)
            if c.type == .approval, recorded.answer?.hasPrefix("failed: ") == true, !line.isEmpty { a.refused = line }
            return a
        }
        return Answer(type: c.type.rawValue, id: c.id, text: text, words: words)
    }

    /// What tafs cloud's English words for a failed answer put before why.
    static let didntGoThrough = " · it didn't go through: "

    /// An approval's settled answer (tafs#1283): approved, or connected with its Card next, is done;
    /// already approved; declined; failed with why. Any other value isn't approved. As Android's
    /// `approvalFromStored`.
    static func approval(stored: String, words: String) -> String {
        switch stored {
        case "approved", "connected": return "approved"
        case "declined": return "declined"
        // Coach took it back to put it right, or to show the rules first, and asks again: nothing was approved and nothing
        // failed, whoever pressed what. tafs cloud's words for it are drawn; never "it didn't go through" (as the Mac's
        // `ApprovalLines.answer` and tafs cloud's `settledApprovalAnswer`).
        case "asked again", "rules first": return "asked again"
        default:
            if stored == "already approved" || stored.hasPrefix("already approved:") { return "already approved" }
            if stored.hasPrefix("failed: ") { return stored }
            return notApproved(words)
        }
    }

    /// From a tafs cloud that sends only words: its exact English for approved, already approved and
    /// declined, and its English failed line. Anything else, in any language, isn't approved.
    static func approval(words: String) -> String {
        if let r = words.range(of: didntGoThrough) { return "failed: " + words[r.upperBound...] }
        switch words {
        case "Approved": return "approved"
        case "Already approved": return "already approved"
        case "Declined": return "declined"
        default: return notApproved(words)
        }
    }

    /// An answer this build can't read as an outcome: not approved, said in tafs cloud's own words,
    /// as a card that didn't go through.
    private static func notApproved(_ words: String) -> String { "failed: " + words }

    /// An owner's message in their own words: an answer to a component reads as what
    /// they chose ("Refuse it", "Approve"), never as contract 1's form (kiff/tafs#58).
    func ownerWords(_ text: String) -> String {
        guard let a = Answer(text) else { return text }
        switch SetupComponent.Kind(rawValue: a.type) {
        case .confirm?:
            let options = components.first { $0.id == a.id }?.component.options ?? []
            return options.first { $0.value == a.text }?.label ?? a.text
        case .approval?:
            if a.failed { return Words.Coach.Answer.approveFailed }
            return a.text == "declined" ? Words.Coach.Answer.decline : Words.Approval.approve
        case .signIn?:
            if a.failed { return Words.Coach.Answer.signInFailed }
            return a.text == "not now" ? Words.Common.notNow : Words.Coach.Answer.signedIn
        case .drive?, .appEvent?:
            return a.text == "declined" ? Words.Common.notNow : Words.Approval.approve
        case .questions?:
            let questions = components.first { $0.id == a.id }?.component.questions ?? []
            return QuestionAnswers.words(a.text, questions: questions) ?? a.text
        default:
            return a.text
        }
    }

    /// Whether `stored` is the message the owner sent as `sent`, trimmed (kiff/tafs#138): itself,
    /// or the end of the one it was joined to while queued behind a reply ("…\n\n" + sent).
    static func matchesSent(_ stored: String, _ sent: String) -> Bool {
        stored == sent || stored.hasSuffix("\n\n" + sent)
    }

    /// Whether a newer approval in the thread asks about the same connection (kiff/tafs#138):
    /// then this one is history. Only the newest card for a connection shows its live state,
    /// so one failure doesn't show on every card that names the connection. An approval that
    /// didn't go through is history too once a newer one for the same draft was approved: with
    /// two apps, the Card signed on the second app's card leaves nothing on the first to approve
    /// or decline (as Linux's, kiff/tafs-linux#386, and the Mac's).
    func replaced(_ id: String) -> Bool {
        guard let shown = components.first(where: { $0.component.id == id }) else { return false }
        let c = shown.component
        let failed = c.type == .approval && answer(to: id)?.failed == true
        guard c.grant != nil || (failed && c.draft != nil) else { return false }
        return components.contains { other in
            guard other.component.id != id, other.component.type == .approval, other.firstAt > shown.firstAt else { return false }
            if let grant = c.grant, other.component.grant == grant { return true }
            guard failed, let draft = c.draft, other.component.draft == draft else { return false }
            // Signed by tafs cloud's settled answer alone: "connected" is an app connected with its Card still a draft.
            let settled = components.last { $0.component.id == other.component.id }?.answer?.answer
            return settled == "approved" || settled == "already approved" || settled?.hasPrefix("already approved:") == true
        }
    }

    /// Where a new taf's hand-over stands, from tafs cloud's answer to its result: set up, why
    /// it wasn't (Coach hands it over again), or not answered yet. `listed`: the taf is
    /// already on the account's list. By the card's `ref`: Coach can use an id again, and each
    /// card shows its own answer.
    enum HandOver: Equatable {
        case setUp
        case failed(String)
        case settingUp
    }

    func handOver(_ ref: String, listed: Bool) -> HandOver {
        let outcome = components.first { $0.ref == ref }?.answer?.outcome
        if let why = outcome?.failed { return .failed(why) }
        if outcome?.tafID != nil || listed { return .setUp }
        return .settingUp
    }

    /// tafs cloud's words when the taf was made with no plan, so no run started; nil otherwise.
    func planNeeded(_ ref: String) -> String? {
        components.first { $0.ref == ref }?.answer?.outcome?.planNeeded
    }

    /// What became of an improvement's result, from tafs cloud's answer: the version it made,
    /// why it made none (Coach hears it from tafs cloud), or not answered yet. By the card's
    /// `ref`: two results under one id each show their own version (the 755 retest).
    enum Improvement: Equatable {
        case made(Int)
        case failed(String)
        case preparing
    }

    func improvement(_ ref: String) -> Improvement {
        let outcome = components.first { $0.ref == ref }?.answer?.outcome
        if let why = outcome?.failed { return .failed(why) }
        if let n = outcome?.version { return .made(n) }
        return .preparing
    }

    /// "Refunds' new version wasn't made: why."
    static func notImproved(_ name: String, _ why: String) -> String {
        return Words.Coach.notImproved(owner: name, why: why.trimmingCharacters(in: CharacterSet(charactersIn: ". ")))
    }

    /// The components that ask the owner to act, in the thread's order: an approval, a
    /// question or a sign-in.
    var asks: [ShownComponent] {
        items.compactMap { item in
            if case .component(let c) = item, Self.needsOwner.contains(c.component.type) { return c }
            return nil
        }
    }

    /// Folds components as the conversation lists them, oldest first: the latest version of
    /// each card (`ref`, never the bare id: Coach can use one again), at the time it first
    /// appeared. A notice shown again with other words is drawn at its new time, not the first
    /// one's: Coach shows the rules again under the same id once they change, and the confirm
    /// that agrees to them comes right after. Kept at the first time, the new rules were drawn
    /// far above, where the owner never looked, and the confirm stood alone. A confirm shown again
    /// moves to its new time too, so a rules confirm shown again with its rules stays under them,
    /// answered or not. (After an answer, tafs cloud's key makes it a new card anyway.)
    static func fold(_ shown: [TafsCloud.Shown]) -> [ShownComponent] {
        var out: [ShownComponent] = []
        for s in shown {
            let ref = s.key ?? ShownComponent.ref(s.session, s.component.id)
            if let i = out.firstIndex(where: { $0.ref == ref }) {
                if s.component.type == .confirm || (s.component.type == .notice && s.component != out[i].component) {
                    out[i] = ShownComponent(firstAt: s.at, session: out[i].session, run: s.run, component: s.component, answer: s.answer, key: out[i].key)
                    continue
                }
                out[i].component = s.component
                // tafs cloud puts an answer on the latest card with its id: a card shown again waits anew.
                out[i].answer = s.answer
            } else {
                out.append(ShownComponent(firstAt: s.at, session: s.session, run: s.run, component: s.component, answer: s.answer, key: s.key))
            }
        }
        return out
    }
}
