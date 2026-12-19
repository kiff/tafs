import Combine
import Foundation

/// One taf's doors, for its Doors tab and the knocks in its chat, read from tafs cloud
/// with the owner's session.
@MainActor
final class DoorsModel: ObservableObject {
    @Published private(set) var doors: [TafsCloud.Door] = []
    @Published private(set) var apps: [TafsCloud.DoorApp] = []
    @Published private(set) var knocks: [TafsCloud.Knock] = [] {
        didSet { onKnocks?(openKnocks) }
    }
    /// The open knocks, each time they change: the chat places them at their times.
    var onKnocks: (@MainActor ([TafsCloud.Knock]) -> Void)?
    /// Replies held for the owner to send, and writers the taf couldn't answer, oldest first.
    @Published private(set) var replies: [TafsCloud.HeldReply] = []
    @Published private(set) var unanswered: [TafsCloud.Unanswered] = []
    @Published private(set) var loaded = false
    @Published private(set) var busy = false
    @Published var error: String?
    /// The door's mail threads, as tafs cloud lists them (waiting on the owner first). A read that fails keeps the last list
    /// and says so (`casesError`): what a case covers shows nowhere else, so it never vanishes without a sign.
    @Published private(set) var cases: [TafsCloud.DoorCaseRow] = [] {
        // A case drawn or no longer drawn changes which knocks the chat places; a read that gives the same cases tells it nothing.
        didSet { if oldValue.map(\.id) != cases.map(\.id) { onKnocks?(openKnocks) } }
    }
    @Published private(set) var casesError: String?
    /// The thread open on Activity, read whole when its row is tapped.
    @Published private(set) var openCase: TafsCloud.DoorCase?

    private let cloud: TafsCloud
    /// tafs cloud's id for the taf.
    private let tafID: String
    private let signIn: VendorSigningIn
    /// Signs a change to a door "From another application" : the method, path and raw body, after Face ID
    /// or the fingerprint, with the words the prompt shows. Answers the `KIFF-Device-Signature` header's value.
    typealias SignRequest = @MainActor (_ method: String, _ path: String, _ body: Data, _ reason: String) async throws -> String
    private let sign: SignRequest?
    /// This phone's signed read of its planque grants, for a new door's request; nil when the phone holds no key.
    typealias GrantsProof = @MainActor () async -> String?
    private let proof: GrantsProof?

    /// A key made on this phone, shown once: the key screen reads it, and `keyShown()` forgets it.
    @Published private(set) var issued: TafsCloud.IssuedKey?

    init(cloud: TafsCloud, tafID: String, signIn: VendorSigningIn? = nil, sign: SignRequest? = nil, proof: GrantsProof? = nil) {
        self.cloud = cloud
        self.tafID = tafID
        self.signIn = signIn ?? VendorSignIn()
        self.sign = sign
        self.proof = proof
    }

    /// The open knocks to draw: one on a drawn case is on that case's thread instead (the chat, the door and Activity alike).
    var openKnocks: [TafsCloud.Knock] { knocks.filter { $0.state == "open" && !isCovered($0.caseID) } }
    /// The held replies and the writers it couldn't answer to draw: one on a drawn case is on that case's thread instead.
    var shownReplies: [TafsCloud.HeldReply] { replies.filter { !isCovered($0.caseID) } }
    var shownUnanswered: [TafsCloud.Unanswered] { unanswered.filter { !isCovered($0.caseID) } }

    /// The apps that can still be turned on: one door of each per taf.
    var addable: [TafsCloud.DoorApp] {
        apps.filter { app in !doors.contains { $0.kind == app.kind } }
    }

    /// Waits between tries of a read that failed: a device's first request after it wakes
    /// often times out (kiff/tafs#236, item 22).
    var retryDelays: [UInt64] = [1_000_000_000, 3_000_000_000]

    /// How many door changes this device has sent (a door added, changed or removed, a key made or revoked, a reply sent
    /// or dropped, a knock answered), as Android's `doorChanges`: a read begun before one is older than the change's own
    /// answer, so it's dropped rather than drawn over that answer, or over the refusal it says.
    private var changes = 0

    /// A change starts: any read already on its way is now older than what the change will say.
    private func changing() { changes += 1 }

    /// A change's request to tafs cloud, counted again when it ends, answered or refused: a read begun while it was on
    /// its way may have been read before it landed, so it's dropped too. A read begun after this is drawn.
    private func sending<T>(_ request: () async throws -> T) async rethrows -> T {
        defer { changes += 1 }
        return try await request()
    }

    /// Reads the doors, trying again quietly when a read fails; only a read that keeps
    /// failing says so, in plain words. A read a change from this device overtook is dropped, its failure too (`changes`).
    func load() async {
        if Screenshots.enabled {
            (doors, apps, knocks) = (Self.sample.doors, Self.sample.apps, Self.sample.knocks)
            loaded = true
            return
        }
        let begun = changes
        for attempt in 0...retryDelays.count {
            do {
                let r = try await cloud.doors(tafID)
                // A change sent since this read began: its answer is newer than this read. Drop the read; nothing is wiped.
                guard changes == begun else { return }
                doors = r.doors
                apps = r.apps
                knocks = r.knocks
                replies = r.replies
                unanswered = r.unanswered
                loaded = true
                error = nil
                // The cases with the doors, so every screen leaves the same covered items out from the first draw.
                await loadCases()
                return
            } catch is CancellationError {
                // The screen went away before the read ended: nothing went wrong.
                return
            } catch let error as URLError where error.code == .cancelled {
                return
            } catch {
                guard attempt < retryDelays.count else { break }
                do { try await Task.sleep(nanoseconds: retryDelays[attempt]) } catch { return }
            }
        }
        guard changes == begun else { return }
        error = Words.Door.notRead
    }

    /// Turns a door on: email at once; WhatsApp after its signup.
    func add(_ app: TafsCloud.DoorApp) async -> TafsCloud.Door? {
        let cloud = cloud, tafID = tafID, proof = await proof?()
        return await work {
            guard app.kind == "whatsapp" else { return try await cloud.addDoor(tafID, app: app.id, proof: proof) }
            guard let page = cloud.whatsappSignupURL(tafID) else { return nil }
            let back = try await self.signIn.signIn(at: page)
            let q = Self.query(back)
            guard let code = q["code"], !code.isEmpty else { throw DoorsError(Words.Door.whatsappSignupDidNotFinish) }
            return try await cloud.addDoor(tafID, app: app.id, extra: [
                "code": code, "phone_number_id": q["phone_number_id"] ?? "", "waba_id": q["waba_id"] ?? "",
            ], proof: proof)
        }
    }

    /// A Slack door on one channel of one Slack bot connection, once planque subscribed that
    /// channel with the owner's approval: tafs cloud routes what's written there to the taf.
    func addSlack(_ app: TafsCloud.DoorApp, grant: String, channel: String, trigger: String) async -> TafsCloud.Door? {
        let cloud = cloud, tafID = tafID, proof = await proof?()
        return await work {
            try await cloud.addDoor(tafID, app: app.id, extra: ["grant": grant, "channel": channel, "trigger": trigger], proof: proof)
        }
    }

    func setOpen(_ door: TafsCloud.Door, _ open: Bool) async {
        // An `api` door opens again only signed (`reopen`): pausing it is always safe.
        guard !(door.isAPI && open) else { return }
        let cloud = cloud, tafID = tafID
        _ = await work { try await cloud.setDoorOpen(tafID, door: door.id, open: open) }
    }

    /// The email door's answer settings (design/door-switches-apple-mockup): "answers anyone whose address is proven" and
    /// "sends its replies by itself". Turning either on lets the taf write to someone outside with no one reading first,
    /// so it's signed over the exact request behind Face ID, in tafs cloud's `on_prompt` words; turning off is a tap. Only on
    /// an email door that proves who writes. A refusal, or a cancelled Face ID, sends or keeps nothing: the switch shows the
    /// door as tafs cloud last answered.
    func setAnswers(_ door: TafsCloud.Door, replies: String? = nil, provenSenders: Bool? = nil, reason: String) async {
        guard door.hasAnswerSettings, replies != nil || provenSenders != nil, !busy else { return }
        let cloud = cloud, tafID = tafID
        let body = TafsCloud.doorAnswersBody(replies: replies, provenSenders: provenSenders)
        var signature: String?
        // Busy from the first tap, as the API door's signed acts: the switches are disabled while Face ID asks, so a
        // second tap can't start a second prompt.
        busy = true
        defer { busy = false }
        if TafsCloud.doorAnswersWiden(replies: replies, provenSenders: provenSenders) {
            guard let sign else { return }
            do {
                signature = try await sign("PATCH", cloud.doorPath(tafID, door: door.id), body, reason)
            } catch {
                // Face ID cancelled or refused: nothing is sent, and the switch stays as it was.
                if !(error is CancellationError) { self.error = Self.words(error) }
                return
            }
        }
        // A refusal changes no door here, so the switch stays as tafs cloud last answered, with its words in `error`.
        _ = await work { try await cloud.setDoorAnswers(tafID, door: door.id, body: body, signature: signature) }
    }

    /// Removes a door. An `api` door is never removed unsigned: it goes through `removeAPI(_:reason:)`.
    func remove(_ door: TafsCloud.Door) async {
        guard !door.isAPI else { return }
        let cloud = cloud, tafID = tafID
        _ = await work { () -> TafsCloud.Door? in
            try await cloud.removeDoor(tafID, door: door.id)
            self.doors.removeAll { $0.id == door.id }
            return nil
        }
    }

    func pair(_ door: TafsCloud.Door, sender: String, name: String) async {
        let sender = sender.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !sender.isEmpty else { return }
        let cloud = cloud, tafID = tafID
        _ = await work { try await cloud.pair(tafID, door: door.id, sender: sender, name: name) }
    }

    func unpair(_ door: TafsCloud.Door, _ key: TafsCloud.Door.Key) async {
        let cloud = cloud, tafID = tafID
        _ = await work { try await cloud.unpair(tafID, door: door.id, sender: key.id) }
    }

    // MARK: A door "From another application" (`api`)

    /// A new key for an `api` door, signed: shown once (`issued`), then only its last four. Nil when the owner didn't
    /// confirm it, or tafs cloud refused; `error` says why.
    @discardableResult
    func newKey(_ door: TafsCloud.Door, name: String, reason: String) async -> TafsCloud.IssuedKey? {
        guard let sign else { return nil }
        let cloud = cloud, tafID = tafID
        let body = TafsCloud.newKeyBody(name: name)
        let path = cloud.doorKeysPath(tafID, door: door.id)
        changing()
        busy = true
        defer { busy = false }
        do {
            let signature = try await sign("POST", path, body, reason)
            let key = try await sending { try await cloud.newKey(tafID, door: door.id, body: body, signature: signature) }
            issued = key
            error = nil
            await load()
            return key
        } catch {
            self.error = Self.words(error)
            return nil
        }
    }

    /// Where an `api` door's caller sends work: its address on tafs cloud, whole.
    func endpoint(_ door: TafsCloud.Door) -> String {
        APIDoorText.endpoint(door, base: cloud.baseURL)
    }

    /// The key screen was left: the key is never shown again.
    func keyShown() { issued = nil }

    /// Revokes an `api` door's key, signed: requests it sent that haven't started are cancelled; one that's running finishes.
    func revoke(_ door: TafsCloud.Door, _ key: TafsCloud.Door.Key, reason: String) async {
        guard let sign else { return }
        let cloud = cloud, tafID = tafID
        let path = cloud.doorKeyPath(tafID, door: door.id, key: key.id)
        changing()
        busy = true
        defer { busy = false }
        do {
            let signature = try await sign("DELETE", path, Data(), reason)
            try await sending { try await cloud.revokeKey(tafID, door: door.id, key: key.id, signature: signature) }
            error = nil
            await load()
        } catch {
            self.error = Self.words(error)
        }
    }

    /// Removes an `api` door, signed: its keys stop working with it.
    func removeAPI(_ door: TafsCloud.Door, reason: String) async {
        guard let sign, door.isAPI else { return }
        let cloud = cloud, tafID = tafID
        let path = cloud.doorPath(tafID, door: door.id)
        changing()
        busy = true
        defer { busy = false }
        do {
            let signature = try await sign("DELETE", path, Data(), reason)
            try await sending { try await cloud.removeAPIDoor(tafID, door: door.id, signature: signature) }
            doors.removeAll { $0.id == door.id }
            error = nil
        } catch {
            self.error = Self.words(error)
        }
    }

    /// Opens a paused `api` door again, signed. Pausing it (`setOpen(door, false)`) needs no signature.
    func reopen(_ door: TafsCloud.Door, reason: String) async {
        guard let sign else { return }
        let cloud = cloud, tafID = tafID
        let path = cloud.doorPath(tafID, door: door.id)
        changing()
        busy = true
        defer { busy = false }
        do {
            let signature = try await sign("PATCH", path, TafsCloud.reopenBody, reason)
            let opened = try await sending { try await cloud.reopenDoor(tafID, door: door.id, signature: signature) }
            if let i = doors.firstIndex(where: { $0.id == opened.id }) { doors[i] = opened }
            error = nil
        } catch {
            self.error = Self.words(error)
        }
    }

    /// A refusal in plain words: tafs cloud's own when it gives them, else the system's.
    private static func words(_ error: Error) -> String {
        (error as? TafsCloud.CloudError)?.words ?? error.localizedDescription
    }

    /// The owner's answer to a knock. "do" starts the taf's run from their words.
    func answer(_ knock: TafsCloud.Knock, _ action: String, say: String? = nil) async {
        changing()
        busy = true
        defer { busy = false }
        do {
            try await sending { try await cloud.answerKnock(tafID, knock: knock.id, action: action, say: say) }
            // Pairing keeps the message waiting, with Do it and Ignore (kiff/tafs#236, item 18).
            if action == "pair" { await load() } else { knocks.removeAll { $0.id == knock.id } }
            error = nil
        } catch let e as TafsCloud.CloudError where e.status == 429 && e.words == nil {
            // In the app's words, as the chat says it, not tafs cloud's (the 755 retest).
            self.error = Words.Door.Knock.tooMany
        } catch {
            self.error = error.localizedDescription
        }
    }

    // MARK: - Mail threads (docs/doors.md, "Cases")

    /// Reads the threads, on Activity after the doors: none where tafs cloud keeps none (404 reads as no cases, as
    /// Android); a failed read keeps the last. A read a change from this phone overtook is dropped, as the doors' read is.
    /// Whether an item (a knock, a held reply, a writer the taf couldn't answer) is on a case drawn from the cases list: it's
    /// drawn on that case's thread only, never twice, on every screen. The lists stay whole and are filtered when drawn, so an
    /// item whose case leaves the list shows again at once.
    func isCovered(_ caseID: String?) -> Bool {
        guard let caseID else { return false }
        return cases.contains { $0.id == caseID }
    }

    func loadCases() async {
        if Screenshots.enabled { return }
        let begun = changes
        do {
            let rows = try await cloud.cases(tafID)
            guard changes == begun else { return }
            cases = rows
            casesError = nil
        } catch let e as TafsCloud.CloudError where e.status == 404 {
            guard changes == begun else { return }
            cases = []
            casesError = nil
        } catch is CancellationError {
            return
        } catch {
            guard changes == begun else { return }
            casesError = Words.Door.notRead
        }
    }

    /// Opens a thread: read whole, its messages and the taf's proposal, with the buttons tafs cloud offers now.
    func open(case id: String) async {
        do {
            openCase = try await cloud.doorCase(tafID, case: id)
            error = nil
        } catch is CancellationError {
        } catch {
            self.error = Self.words(error)
        }
    }

    /// Back to the list.
    func closeCase() { openCase = nil }

    /// Takes one of the case's actions, as tafs cloud offers it. Send and Reply myself are signed behind tafs cloud's prompt
    /// over the exact body; Send of the draft only when this phone's hash of the text drawn is tafs cloud's, else the case is
    /// read again and nothing is signed. A refusal (409, not offered now) reads the case again. True when it was taken.
    @discardableResult
    func act(_ view: TafsCloud.DoorCase, _ action: TafsCloud.DoorCase.Action, text: String?) async -> Bool {
        let body: Data
        switch action.id {
        case "send":
            guard let draft = view.proposal?.draft else { return false }
            // An edit cleared to nothing sends nothing.
            if let text, text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return false }
            guard draft.drawnAsServed, let b = TafsCloud.sendBody(draft, edited: text) else { await open(case: view.id); return false }
            body = b
        case "reply_myself":
            guard let text, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return false }
            body = TafsCloud.caseActionBody(action: "reply_myself", text: text, textSHA256: TafsCloud.textSHA256(text))
        case "do_it":
            body = TafsCloud.caseActionBody(action: "do_it", say: text)
        default:
            body = TafsCloud.caseActionBody(action: action.id)
        }
        var signature: String?
        if action.isSigned {
            guard let sign, let prompt = action.prompt else { return false }
            do {
                signature = try await sign("POST", cloud.caseActionsPath(tafID, case: view.id), body, prompt)
            } catch {
                return false // Face ID closed: nothing went.
            }
        }
        changing()
        busy = true
        defer { busy = false }
        do {
            try await sending { try await cloud.takeCaseAction(tafID, case: view.id, body: body, signature: signature) }
            error = nil
            await open(case: view.id)
            await loadCases()
            return true
        } catch {
            // Read again first, then say why: the re-read clears the error, so the refusal's words are set after it.
            let why = Self.words(error)
            await open(case: view.id)
            self.error = why
            return false
        }
    }

    // MARK: - Held replies and writers it couldn't help

    /// Sends a held reply: exactly the text drawn. The phone's own hash of that text must be tafs cloud's before Face ID
    /// is even asked; then the approval key signs `{action: "send", text_sha256}` behind tafs cloud's prompt. A reply that
    /// changed since (409 `reply_changed`) is read again and says why nothing went. Closing Face ID sends nothing.
    /// True when it went.
    @discardableResult
    func send(_ reply: TafsCloud.HeldReply) async -> Bool {
        guard let sign, reply.words.signable else { return false }
        guard TafsCloud.textSHA256(reply.text) == reply.textSHA256 else {
            await load()
            error = reply.words.changed
            return false
        }
        changing()
        busy = true
        defer { busy = false }
        let body = TafsCloud.sendReplyBody(textSHA256: reply.textSHA256)
        let path = cloud.replyPath(tafID, run: reply.run)
        do {
            let signature = try await sign("POST", path, body, reply.words.prompt)
            try await sending { try await cloud.answerReply(tafID, run: reply.run, body: body, signature: signature) }
            replies.removeAll { $0.run == reply.run }
            error = nil
            return true
        } catch let e as TafsCloud.CloudError where e.code == "reply_changed" {
            await load()
            error = e.words ?? reply.words.changed
        } catch is CancellationError {
            // Face ID closed: nothing went.
        } catch {
            self.error = Self.words(error)
        }
        return false
    }

    /// Don't send: nothing goes, so nothing is signed.
    func discard(_ reply: TafsCloud.HeldReply) async {
        await answerUnsigned(run: reply.run)
    }

    /// Answer them yourself: the text exactly as typed (nothing trimmed or changed), with the phone's own hash of it,
    /// signed behind tafs cloud's prompt. A blank answer sends nothing; a refusal keeps the writer and says why.
    /// True when it went.
    @discardableResult
    func answer(_ writer: TafsCloud.Unanswered, text: String) async -> Bool {
        guard let sign, writer.words.signable, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return false }
        changing()
        busy = true
        defer { busy = false }
        let body = TafsCloud.answerBody(text: text)
        let path = cloud.replyPath(tafID, run: writer.run)
        do {
            let signature = try await sign("POST", path, body, writer.words.prompt)
            try await sending { try await cloud.answerReply(tafID, run: writer.run, body: body, signature: signature) }
            unanswered.removeAll { $0.run == writer.run }
            error = nil
            return true
        } catch let e as TafsCloud.CloudError where e.code == "reply_changed" {
            error = e.words ?? writer.words.changed
        } catch is CancellationError {
            // Face ID closed: nothing went.
        } catch {
            self.error = Self.words(error)
        }
        return false
    }

    /// Ignore: nothing goes, so nothing is signed.
    func ignore(_ writer: TafsCloud.Unanswered) async {
        await answerUnsigned(run: writer.run)
    }

    private func answerUnsigned(run: String) async {
        changing()
        busy = true
        defer { busy = false }
        do {
            try await sending { try await cloud.answerReply(tafID, run: run, body: TafsCloud.discardReplyBody, signature: nil) }
            replies.removeAll { $0.run == run }
            unanswered.removeAll { $0.run == run }
            error = nil
        } catch {
            self.error = Self.words(error)
        }
    }

    // MARK: -

    /// A change on tafs cloud that answers with the door: it replaces the one shown.
    private func work(_ change: @escaping () async throws -> TafsCloud.Door?) async -> TafsCloud.Door? {
        changing()
        busy = true
        defer { busy = false }
        do {
            guard let door = try await sending(change) else { return nil }
            if let i = doors.firstIndex(where: { $0.id == door.id }) { doors[i] = door } else { doors.append(door) }
            return door
        } catch VendorSignIn.SignInError.cancelled {
            return nil
        } catch {
            self.error = error.localizedDescription
            return nil
        }
    }

    static func query(_ url: URL) -> [String: String] {
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        return Dictionary(items.compactMap { i in i.value.map { (i.name, $0) } }, uniquingKeysWith: { a, _ in a })
    }
}

extension DoorsModel {
    /// The docs' screenshot (`-screen doors`): an email door at an address no one owns, the
    /// owner paired, and one stranger's knock waiting.
    static let sample = TafsCloud.Doors(
        doors: [TafsCloud.Door(id: "door_sample", app: "email", kind: "email", label: Words.Sample.Tool.email, open: true,
                               address: "refunds@tafs.example", proof: "proven",
                               how: Words.Door.checksSenderServerSignedMessage,
                               keys: [.init(id: "you@company.example", name: Words.Door.Key.you, auto: true), .init(id: "ana@company.example", name: "Ana")],
                               today: 3, limit: 20, resting: false, othersToday: 1, othersLimit: 10)],
        apps: [TafsCloud.DoorApp(id: "email", label: Words.Sample.Tool.email, kind: "email", proof: "proven", how: Words.Door.checksSenderServerSignedMessage)],
        knocks: [TafsCloud.Knock(id: "knock_sample", door: "door_sample", app: "email", from: "mara@customer.example", name: "Mara",
                                 proof: "pass", subject: Words.Door.refundRequest, text: Words.Door.hiLikeBackOrder,
                                 at: Date().addingTimeInterval(-600))])
}

struct DoorsError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}
