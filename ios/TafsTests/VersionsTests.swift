import Combine
import XCTest
@testable import Tafs

/// A taf's versions on its page (kiff/tafs#107): listed like app builds, tried with KIFF
/// deciding each write, and made live with one Face ID.
@MainActor
final class VersionsTests: XCTestCase {
    override func tearDown() {
        Keychain.delete(AppModel.tokenAccount)
        Keychain.delete(AppModel.tenantAccount)
        Keychain.delete(AppModel.keyedAccount)
        super.tearDown()
    }

    /// A model signed in on this phone (account t_01) whose one taf is Rae, depl_1 on tafs cloud.
    private func kiffModel(signer: ApprovalSigning, viewOnly: Bool = false) async -> (AppModel, UUID) {
        StubProtocol.responses = [:]
        StubProtocol.sent = []
        StubProtocol.thenRespond = [:]
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let kiff = KIFFClient(baseURL: URL(string: "https://api.test")!, session: session)
        let cloud = TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session)
        let model = AppModel(signer: signer, kiff: kiff, cloud: cloud)
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([HomeJSON.rae]))
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[{"id":"depl_1","name":"Rae","job":"refunds","kiff_agent":"rae-k3f9","status":"active"}]}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01", viewOnly: viewOnly)
        let rae = model.tafs.first { $0.name == "Rae" }
        return (model, try! XCTUnwrap(rae?.id))
    }

    private func sent(_ method: String, _ path: String) -> [URLRequest] {
        StubProtocol.sent.filter { $0.httpMethod == method && $0.url?.path == path }
    }

    private static let begun = #"{"switching":{"n":2,"draft":"d_02","at":"2026-10-20T08:00:00Z"}}"#
    private static let plainSwitch = #"{"switching":{"n":1,"at":"2026-10-20T08:00:00Z"}}"#
    /// A switch to a version tafs cloud says a plain tap installs: only its words change, under Cards that hold every write.
    private static let tapSwitch = #"{"switching":{"n":1,"at":"2026-10-20T08:00:00Z"},"change":{"kind":"words","changed":["instructions"],"confirm":"tap"}}"#
    /// The SHA-256 of an empty body, as `kiff.request.v1` carries it.
    private static let emptyBodyHash = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"

    /// What the approval key signed for `POST <path>` with an empty body: `kiff.request.v1`, the tenant, the method, the
    /// path and the body's hash, then the time it was signed.
    private func signedLive(_ signed: [String], _ path: String) -> Bool {
        signed.count == 1 && signed[0].hasPrefix(["kiff.request.v1", "t_01", "POST", path, Self.emptyBodyHash, ""].joined(separator: "\n"))
    }

    private static let twoVersions = #"{"versions":[{"n":1,"by":"setup","created":"2026-10-19T09:00:00Z","digest":"d1","live":true},{"n":2,"note":"Asks for the order number first","by":"setup","created":"2026-10-20T07:00:00.5Z","digest":"d2","live":false,"draft":"d_02"}]}"#

    func testSizeEditsKeepEarlierChangesAndWaitForConfirmation() async throws {
        let (model, id) = await kiffModel(signer: StubSigner())
        StubProtocol.responses["GET /v1/me/access"] = (200, #"{"agents":{"rae-k3f9":{"use":true,"oversee":true,"manage":true,"groups":[]}}}"#)
        await model.refreshPeople()
        XCTAssertTrue(model.manages(id))

        func setting(_ time: String, email: Bool = true) -> [String: Any] {
            ["wakes": [["kind": "schedule", "form": "weekdays", "at": time]], "busy": "latest",
             "results": email ? ["app", "owner_email"] : ["app"], "why": "Refund double charges",
             "what": [["label": "Check", "words": "Look up the charge"]]]
        }
        func json(_ body: [String: Any]) throws -> String { String(decoding: try JSONSerialization.data(withJSONObject: body), as: UTF8.self) }
        func dial(_ time: String, pending: Int? = nil, shown: Int? = nil) throws -> String {
            var body: [String: Any] = ["version": 7, "setting": setting(time),
                "wakes": [["id": "schedule", "label": "Weekdays", "size": ["label": "Time", "index": time == "09:00" ? 1 : 0,
                    "choices": [["label": "08:00", "setting": setting("08:00")], ["label": "09:00", "setting": setting("09:00")]]]]],
                "results": [["id": "email", "label": "Email", "size": ["label": "On or off", "index": 1,
                    "choices": [["label": "Off", "setting": setting(time, email: false)], ["label": "On", "setting": setting(time)]]]]]]
            if let pending { body["draft"] = ["version": pending, "words": ["Pending changes"]]; body["pending"] = ["version": pending, "changes": 1] }
            if let shown { body["shown"] = shown }
            return try json(body)
        }
        let route = "/v1/tafs/depl_1/knob"
        StubProtocol.responses["GET " + route] = (200, try dial("09:00"))
        await model.loadKnob(id)
        let old = try XCTUnwrap(model.knobs[id]?.wakes.first)
        StubProtocol.responses["PUT " + route] = (200, #"{"version":8,"words":["08:00"]}"#)
        StubProtocol.thenRespond["PUT " + route] = ["GET " + route: (200, try dial("09:00", pending: 8))]
        StubProtocol.responses["GET " + route + "?version=8"] = (200, try dial("08:00", pending: 8, shown: 8))
        let first = await model.adjustKnob(id, item: old, direction: -1)
        XCTAssertTrue(first)
        XCTAssertEqual(model.knobs[id]?.shown, 8)
        let stale = await model.adjustKnob(id, item: old, direction: -1)
        XCTAssertFalse(stale, "a button from an earlier render cannot replace the draft")
        let email = try XCTUnwrap(model.knobs[id]?.results.first)
        StubProtocol.responses["PUT " + route] = (200, #"{"version":9,"words":["08:00","No email"]}"#)
        StubProtocol.thenRespond["PUT " + route] = ["GET " + route: (200, try dial("09:00", pending: 9))]
        // A lost preview keeps the new version known, and disables older choices.
        StubProtocol.responses["GET " + route + "?version=9"] = (500, #"{"error":"try again"}"#)
        let second = await model.adjustKnob(id, item: email, direction: -1)
        XCTAssertTrue(second, "the change was saved even when its preview could not be read")
        let blocked = await model.adjustKnob(id, item: email, direction: -1)
        XCTAssertFalse(blocked)
        let puts = sent("PUT", route)
        XCTAssertEqual(puts.count, 2)
        let body = try XCTUnwrap(try JSONSerialization.jsonObject(with: XCTUnwrap(puts.last?.httpBody)) as? [String: Any])
        XCTAssertEqual((body["wakes"] as? [[String: Any]])?.first?["at"] as? String, "08:00")
        XCTAssertEqual(body["results"] as? [String], ["app"])
        XCTAssertEqual((body["when"] as? [String: Any])?["busy"] as? String, "latest")
        XCTAssertEqual(body["why"] as? String, "Refund double charges")
        XCTAssertFalse(StubProtocol.sent.contains { $0.url?.path.hasSuffix("/live") == true || $0.url?.path.hasSuffix("/switch") == true })
        model.forgetSession()
        XCTAssertTrue(model.knobs.isEmpty && model.knobChanges.isEmpty)
    }

    /// Coach mode (kiff/tafs#138): opened on a taf, a new conversation takes that taf as its
    /// context; closed and opened again elsewhere, it's as it was; New conversation is on no
    /// taf, even on that taf's page (item 36), and the taf is one tap away.
    func testCoachModeOpensOnTheTafOnScreenAndKeepsAConversation() async throws {
        let (model, id) = await kiffModel(signer: StubSigner())
        // Coach mode is on a taf its manager opens Coach on.
        StubProtocol.responses["GET /v1/me/access"] = (200, #"{"agents":{"rae-k3f9":{"use":true,"oversee":true,"manage":true,"groups":[]}}}"#)
        await model.refreshPeople()
        let cloudID = try XCTUnwrap(model.cloudTaf(for: id)?.id)
        model.newSetupChat()
        model.tafOnScreen = id
        model.openCoach()
        XCTAssertTrue(model.coachOpen)
        XCTAssertEqual(model.setupImproving?.id, cloudID, "a new conversation takes the taf on screen")

        model.coachOpen = false
        model.tafOnScreen = nil
        model.openCoach()
        XCTAssertEqual(model.setupImproving?.id, cloudID, "closing kept it, and ✦ reopens it")

        model.newCoachConversation()
        XCTAssertNil(model.setupImproving, "a new one anywhere else has no taf in mind")
        // Nothing in it yet: New conversation keeps it (the view shows its top), never a dead tap.
        XCTAssertTrue(model.coachChatIsEmpty)

        // On the taf's page, New conversation is still on no taf: "I want a taf that…" there
        // made the open taf's next version (kiff/tafs#138, item 36).
        model.tafOnScreen = id
        model.newCoachConversation()
        XCTAssertNil(model.setupImproving, "New conversation on a taf's page is on no taf")
        model.improveTaf(id)
        XCTAssertEqual(model.setupImproving?.id, cloudID, "its offer improves the taf on screen")
        XCTAssertFalse(model.coachChatIsEmpty, "one on a taf gives way to a new one, on no taf")
    }

    /// Coach opens on the taf on screen only for someone who manages it: tafs cloud takes improving a taf only
    /// from them, as every other way into Coach on a taf. Anyone else gets Coach on no taf.
    func testCoachOpensOnATafOnlyForItsManager() async throws {
        let (model, id) = await kiffModel(signer: StubSigner())
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([HomeJSON.rae, HomeJSON.entry(agent: "example-other", name: "Other", id: "depl_9")]))
        await model.refresh()
        let other = try XCTUnwrap(model.tafs.first { $0.name == "Other" }?.id)
        StubProtocol.responses["GET /v1/me/access"] = (200, #"{"agents":{"rae-k3f9":{"use":true,"oversee":true,"manage":true,"groups":[]},"setup":{"use":true,"oversee":false,"manage":false,"groups":[]}}}"#)
        await model.refreshPeople()
        XCTAssertTrue(model.manages(id))
        XCTAssertTrue(model.mayUseCoach, "KIFF lets this person use Coach")
        XCTAssertFalse(model.manages(other), "KIFF gives no manage on it")
        model.newSetupChat()
        model.tafOnScreen = other
        model.openCoach()
        XCTAssertTrue(model.coachOpen)
        XCTAssertNil(model.setupImproving, "not a taf this person manages: Coach on no taf")
        model.coachOpen = false
        model.tafOnScreen = id
        model.openCoach()
        XCTAssertEqual(model.setupImproving?.id, "depl_1", "their own taf: Coach mode on it")
        // Needs you's Change the limit in Coach: the same gate, since a limit is the taf's Card.
        XCTAssertTrue(model.mayImproveInCoach(id))
        XCTAssertFalse(model.mayImproveInCoach(other), "not their taf: no Change the limit in Coach")
    }

    /// Files picked in a plain chat stay in that chat's tray: Coach opened on a taf has its own, empty, so an improvement's
    /// first message carries none and holds none back, and there's no paperclip while it improves. Back in a plain new
    /// conversation, the files are there to send.
    func testFilesWaitForTheNextMessageWhileCoachImprovesATaf() async throws {
        let (model, id) = await kiffModel(signer: StubSigner())
        let ref = TafsCloud.AttachmentRef(id: "att_1", kind: "text", mediaType: "text/plain", name: "policy.txt", size: 12)
        model.newSetupChat()
        model.putBackFiles([PendingFile(id: UUID(), name: "policy.txt", mediaType: "text/plain", thumbnail: nil, state: .ready(ref))], AppModel.setupFiles)
        XCTAssertFalse(model.improvementHoldsFiles, "a plain chat sends its files")
        model.improveTaf(id)
        XCTAssertNotNil(model.setupImproving)
        XCTAssertEqual(model.files(AppModel.setupFiles).map(\.name), [], "the taf's conversation has its own tray")
        XCTAssertFalse(model.improvementHoldsFiles, "so nothing is held back from its first message")
        XCTAssertNil(model.filesTarget(AppModel.setupFiles), "and no paperclip while it improves")
        XCTAssertEqual(Words.Coach.improveNoFiles, "Files go with your next message: send this one first, then attach them.")
        model.newSetupChat()
        XCTAssertEqual(model.files(AppModel.setupFiles).map(\.name), ["policy.txt"], "back in a plain new conversation: its files")
        XCTAssertFalse(model.improvementHoldsFiles)
    }

    /// A run's Ask Coach shows only for someone who may use Coach and manages the taf; the sample shows it.
    func testARunsAskCoachIsOnlyForWhoMayImproveTheTaf() {
        XCTAssertTrue(KnobRequestDetail.offersAskCoach(mode: .kiff, mayUseCoach: true, manages: true))
        XCTAssertFalse(KnobRequestDetail.offersAskCoach(mode: .kiff, mayUseCoach: true, manages: false))
        XCTAssertFalse(KnobRequestDetail.offersAskCoach(mode: .kiff, mayUseCoach: false, manages: true))
        XCTAssertTrue(KnobRequestDetail.offersAskCoach(mode: .sample, mayUseCoach: false, manages: false))
    }

    /// The pencil in Coach opened on a taf ("Improve <taf>") starts a plain Coach chat, with no
    /// taf mode, and it stays plain: Coach closed and opened again on the same taf's page doesn't
    /// put the taf back (the live run: the pencil kept the taf's mode). Another taf's page still
    /// opens on that taf.
    func testThePencilInATafsCoachModeStartsAPlainChat() async throws {
        let (model, first) = await kiffModel(signer: StubSigner())
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([HomeJSON.rae, HomeJSON.entry(agent: "example-second", name: "Second", id: "depl_2")]))
        await model.refresh()
        let second = try XCTUnwrap(model.tafs.first { $0.name == "Second" }?.id)
        // Coach mode is on a taf its manager opens Coach on: both are theirs here.
        StubProtocol.responses["GET /v1/me/access"] = (200, #"{"agents":{"rae-k3f9":{"use":true,"oversee":true,"manage":true,"groups":[]},"example-second":{"use":true,"oversee":true,"manage":true,"groups":[]}}}"#)
        await model.refreshPeople()
        model.tafOnScreen = first
        model.openCoach()
        XCTAssertEqual(model.setupImproving?.id, "depl_1", "Coach mode on the taf")
        XCTAssertFalse(model.coachChatIsEmpty, "so the pencil starts a new chat, not the view's top")

        model.newCoachConversation()
        XCTAssertNil(model.setupImproving, "a plain Coach chat")
        XCTAssertTrue(model.setupFresh)
        XCTAssertTrue(model.coachChatIsEmpty)

        model.coachOpen = false
        model.openCoach()
        XCTAssertNil(model.setupImproving, "opened again on the same taf: still plain")
        XCTAssertTrue(model.coachOpen)

        model.coachOpen = false
        model.tafOnScreen = second
        model.openCoach()
        XCTAssertEqual(model.setupImproving?.id, "depl_2", "another taf's page opens on that taf")

        // The pencil, and "New taf" at the chat's top, both start it this way.
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs")
        let view = try String(contentsOf: root.appendingPathComponent("Views/SetupChatView.swift"), encoding: .utf8)
        XCTAssertTrue(view.contains("Button(action: newConversation) { Image(systemName: \"square.and.pencil\") }"))
        XCTAssertTrue(view.contains("else { landed = true; following = true; model.newCoachConversation() }"))
        XCTAssertTrue(view.contains("startChoice(Words.Home.newTaf, selected: improving == nil) { model.newCoachConversation() }"))
    }

    /// The pencil on an empty chat about a taf opens a plain one (Android 94): the owner opened
    /// Coach on a taf, tapped the pencil, then "Improve <taf>", and the pencil there must not keep
    /// "Improve <taf>" as an empty chat to scroll to the top of. Only an empty plain chat stays.
    func testThePencilOnAnEmptyChatAboutATafOpensAPlainOne() async throws {
        let (model, id) = await kiffModel(signer: StubSigner())
        model.tafOnScreen = id
        model.newCoachConversation()
        XCTAssertTrue(model.coachChatIsEmpty, "an empty plain chat stays")
        model.improveTaf(id)
        XCTAssertNotNil(model.setupImproving)
        XCTAssertTrue(model.setupThread.items.isEmpty, "nothing in it yet")
        XCTAssertFalse(model.coachChatIsEmpty, "an empty chat about a taf gives way")
        // What the pencil does when the chat isn't an empty plain one.
        model.newCoachConversation()
        XCTAssertNil(model.setupImproving, "a plain chat")
        XCTAssertTrue(model.coachChatIsEmpty)
        model.coachOpen = false
        model.openCoach()
        XCTAssertNil(model.setupImproving, "and it stays plain on the same taf's page")
    }

    /// Start a new taf opens Coach mode in a new conversation on no taf, even from a taf's
    /// page (kiff/tafs#138, item 59): the old form is gone.
    func testStartANewTafIsANewCoachConversation() async throws {
        let (model, id) = await kiffModel(signer: StubSigner())
        model.improveTaf(id)
        model.tafOnScreen = id
        model.startNewTaf()
        XCTAssertTrue(model.coachOpen)
        XCTAssertNil(model.setupImproving, "a new taf, not the one on screen")
        XCTAssertTrue(model.setupThread.messages.isEmpty)
    }

    func testOpeningCoachFromAnotherTafDoesNotReuseTheEarlierTafsConversation() async throws {
        let (model, first) = await kiffModel(signer: StubSigner())
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([HomeJSON.rae, HomeJSON.entry(agent: "example-second", name: "Second", id: "depl_2")]))
        await model.refresh()
        let second = try XCTUnwrap(model.tafs.first { $0.name == "Second" }?.id)
        // Coach mode is on a taf its manager opens Coach on: both are theirs here.
        StubProtocol.responses["GET /v1/me/access"] = (200, #"{"agents":{"rae-k3f9":{"use":true,"oversee":true,"manage":true,"groups":[]},"example-second":{"use":true,"oversee":true,"manage":true,"groups":[]}}}"#)
        await model.refreshPeople()
        model.tafOnScreen = first; model.openCoach()
        XCTAssertEqual(model.setupImproving?.id, "depl_1")
        model.coachOpen = false
        model.tafOnScreen = second; model.openCoach()
        XCTAssertEqual(model.setupImproving?.id, "depl_2")
        XCTAssertTrue(model.setupThread.messages.isEmpty)
    }

    func testLoadsATafsVersions() async throws {
        let (model, id) = await kiffModel(signer: StubSigner())
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
        await model.loadVersions(id)
        let list = try XCTUnwrap(model.versions[id])
        XCTAssertEqual(list.map(\.n), [1, 2])
        XCTAssertNil(list[0].note, "a version with no note still loads")
        XCTAssertTrue(list[0].live)
        XCTAssertEqual(list[1].draft, "d_02")
        XCTAssertNil(model.versionErrors[id])
        XCTAssertNil(model.switches[id])

        // A switch that didn't finish shows, to finish or cancel.
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, #"{"versions":[],"switching":{"n":2,"draft":"d_02","at":"2026-10-20T08:00:00Z"}}"#)
        await model.loadVersions(id)
        XCTAssertEqual(model.switches[id]?.n, 2)
    }

    /// Who made a version is tafs cloud's to say (kiff/tafs#380): the app keeps no copy.
    func testWhoMadeAVersionIsReadFromTafsCloud() throws {
        let json = #"{"versions":[{"n":1,"by":"","created":"2026-10-19T09:00:00Z","live":true},{"n":2,"by":"u_bo","by_words":"By someone on your account","created":"2026-10-20T07:00:00Z","live":false}]}"#
        let state = try KIFFClient.decoder.decode(TafsCloud.VersionState.self, from: Data(json.utf8))
        XCTAssertNil(state.versions[0].byWords)
        XCTAssertTrue(VersionsPanel.byline(state.versions[1]).hasPrefix("By someone on your account · "))
    }

    func testAVersionKiffAgentsWroteNamesNoOne() {
        let at = Date(timeIntervalSince1970: 0)
        let upgrade = TafsCloud.Version(n: 3, note: "Its rules were updated", by: nil, created: at, live: true, draft: nil)
        XCTAssertFalse(VersionsPanel.byline(upgrade).contains("By"))
        let setup = TafsCloud.Version(n: 2, note: nil, by: "setup", byWords: "By Coach mode", created: at, live: false, draft: "d_02")
        XCTAssertTrue(VersionsPanel.byline(setup).hasPrefix("By Coach mode · "), "tafs cloud's words")
        XCTAssertTrue(VersionsPanel.byline(setup).hasSuffix(" · brings a new Card"))
    }

    /// A version that brings a Card revision: the switch begins (nothing of the taf runs
    /// from then), one Face ID confirms its draft in KIFF, the version shown, and only then
    /// is it made live.
    func testUsingAVersionConfirmsItsCardThenSwitches() async throws {
        let signer = RecordingSigner()
        let (model, id) = await kiffModel(signer: signer)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/switch"] = (200, Self.begun)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_02"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"draft","version":"v7"}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts/d_02/confirm"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"confirmed","version":"v7"}"#)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/live"] = (200, #"{"live":2}"#)
        await model.loadVersions(id)
        let v2 = try XCTUnwrap(model.versions[id]?.last)

        let done = await model.useVersion(v2, of: id, shownDraft: "v7")
        XCTAssertTrue(done, model.versionErrors[id] ?? "")
        XCTAssertEqual(signer.signed.first, "tafs.cards.v1|t_01|d_02|v7")
        let confirm = try XCTUnwrap(sent("POST", "/v1/me/agent-drafts/d_02/confirm").first)
        XCTAssertNotNil(confirm.value(forHTTPHeaderField: "KIFF-Device-Signature"))
        XCTAssertEqual(sent("POST", "/v1/tafs/depl_1/versions/2/live").count, 1)
        let order = StubProtocol.sent.compactMap(\.url?.path)
        XCTAssertLessThan(try XCTUnwrap(order.firstIndex(of: "/v1/tafs/depl_1/versions/2/switch")),
                          try XCTUnwrap(order.firstIndex(of: "/v1/me/agent-drafts/d_02/confirm")), "the switch begun before the Card changes")
        XCTAssertLessThan(try XCTUnwrap(order.firstIndex(of: "/v1/me/agent-drafts/d_02/confirm")),
                          try XCTUnwrap(order.firstIndex(of: "/v1/tafs/depl_1/versions/2/live")), "the Card first, then the switch")
        XCTAssertNil(model.kiff.setupSigner)
        XCTAssertNil(model.switchingVersion[id])
        // Its Card changed the taf's limits: the list is read again once it's live, so the
        // taf's page shows the new Card without reopening the app.
        let live = try XCTUnwrap(order.lastIndex(of: "/v1/tafs/depl_1/versions/2/live"))
        XCTAssertTrue(order[live...].contains("/v1/home"), "the list read again after the install")
    }

    /// A switch that stopped a task waiting on the owner's answer (tafs cloud names it in `stopped`, with its words): the chat says so, with
    /// Retry on the owner's last message of that session, never silence. A switch that stopped nothing says nothing.
    func testASwitchThatStoppedAWaitingTaskSaysSoAndOffersRetry() async throws {
        let (model, id) = await kiffModel(signer: StubSigner())
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
        StubProtocol.responses["GET /v1/tafs/depl_1/conversation"] = (200, #"{"messages":[{"at":"2026-10-14T09:00:00Z","from":"owner","kind":"message","text":"Refund pi_1","session":"sess_p"},{"at":"2026-10-14T09:05:00Z","from":"owner","kind":"message","text":"Another thing","session":"sess_other"}]}"#)
        await model.loadVersions(id)
        await model.loadChat(id)
        let v2 = try XCTUnwrap(model.versions[id]?.last)
        // Nothing was stopped: no line.
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/switch"] = (200, Self.begun)
        _ = await model.prepareSwitch(v2, of: id, stopBlocking: true)
        XCTAssertNil(model.chatState(id).failedWhy)
        // A stopped session none of whose messages is loaded: the words alone, never another session's message to send again (a message
        // that already ran must not be sent twice).
        let words = "Installing this version stopped what was waiting on your answer: its held call was withdrawn and its message wasn't carried out. You can send it again."
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/switch"] = (200, #"{"switching":{"n":2,"draft":"d_02","at":"2026-10-20T08:00:00Z"},"stopped":[{"run":"run_x","session":"sess_unknown"}],"words":"\#(words)"}"#)
        _ = await model.prepareSwitch(v2, of: id, stopBlocking: true)
        XCTAssertNil(model.chatState(id).ended, "no Retry without that session's message")
        XCTAssertEqual(model.lastError, words, "the words are still said")
        // A task waiting on the owner's answer was stopped: the chat says it, and offers Retry on that session's message.
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/switch"] = (200, #"{"switching":{"n":2,"draft":"d_02","at":"2026-10-20T08:00:00Z"},"stopped":[{"run":"run_p","session":"sess_p"}],"words":"Installing this version stopped what was waiting on your answer: its held call was withdrawn and its message wasn't carried out. You can send it again."}"#)
        let sw = await model.prepareSwitch(v2, of: id, stopBlocking: true)
        XCTAssertEqual(sw?.stopped, [TafsCloud.StoppedRun(run: "run_p", session: "sess_p")])
        XCTAssertEqual(model.chatState(id).ended, .failed(retry: "Refund pi_1"), "that session's message, not the last one")
        XCTAssertEqual(model.chatState(id).failedWhy, words)
        XCTAssertNil(model.chatState(id).awaiting)
    }

    /// Installing a version with its Card while Coach's tools are still to give: the install's
    /// one Face ID gives nothing of Coach's tools, and their own step is asked after it
    /// (docs/coach.md › Coach's tools step), as on Android 1.3.
    func testAnInstallWithCoachsToolsStillToGiveAsksTheirStepAndGivesNothingInsideIt() async throws {
        let signer = RecordingSigner()
        let (model, id) = await kiffModel(signer: signer)
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":{"id":"taf-setup","name":"Setup","job":"setup","kiff_agent":"setup-acme","status":"active","next_run":null,"last_run":null},"tools":{"state":"to_give","connect":{"body":{"connections":[]},"lines":["Read your tafs"]}}}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[]}"#)
        await model.loadSetup()
        XCTAssertEqual(model.coachTools?.toGive, true)
        XCTAssertFalse(model.coachToolsAsked)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/switch"] = (200, Self.begun)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_02"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"draft","version":"v7"}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts/d_02/confirm"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"confirmed","version":"v7"}"#)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/live"] = (200, #"{"live":2}"#)
        await model.loadVersions(id)
        let v2 = try XCTUnwrap(model.versions[id]?.last)
        StubProtocol.sent = []

        let done = await model.useVersion(v2, of: id, shownDraft: "v7")
        XCTAssertTrue(done, model.versionErrors[id] ?? "")
        // The install's one Face ID, the Card's; the request it signs under that Face ID goes
        // to KIFF's confirm. Nothing of Coach's tools is signed.
        XCTAssertEqual(signer.reusedUnlock.count, 1, "one Face ID")
        XCTAssertEqual(signer.signed.first, "tafs.cards.v1|t_01|d_02|v7")
        XCTAssertFalse(signer.signed.contains { $0.hasPrefix("tafs.coach-tools.v1") })
        XCTAssertFalse(signer.signed.contains { $0.contains("/v1/connections/batch") })
        XCTAssertTrue(sent("POST", "/v1/connections/batch").isEmpty)
        XCTAssertTrue(sent("POST", "/v1/me/agent-drafts").isEmpty)
        XCTAssertTrue(model.coachToolsAsked, "their own step is asked")
    }

    /// Coach's tools given: an install with its Card asks no tools step.
    func testAnInstallWithCoachsToolsGivenAsksNoStep() async throws {
        let (model, id) = await kiffModel(signer: RecordingSigner())
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":{"id":"taf-setup","name":"Setup","job":"setup","kiff_agent":"setup-acme","status":"active","next_run":null,"last_run":null},"tools":{"state":"given"}}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[]}"#)
        await model.loadSetup()
        XCTAssertEqual(model.coachTools?.given, true)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/switch"] = (200, Self.begun)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_02"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"draft","version":"v7"}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts/d_02/confirm"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"confirmed","version":"v7"}"#)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/live"] = (200, #"{"live":2}"#)
        await model.loadVersions(id)
        let v2 = try XCTUnwrap(model.versions[id]?.last)

        let done = await model.useVersion(v2, of: id, shownDraft: "v7")
        XCTAssertTrue(done, model.versionErrors[id] ?? "")
        XCTAssertFalse(model.coachToolsAsked)
    }

    /// Back to a version with the taf's current Cards: one Face ID, and the approval key signs the POST that makes it live
    /// itself (`kiff.request.v1`, sent as `KIFF-Device-Signature`), as a removal is. tafs cloud checks it with KIFF.
    func testGoingBackToAVersionWithoutACardAsksOnce() async throws {
        let signer = RecordingSigner()
        let (model, id) = await kiffModel(signer: signer)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/switch"] = (200, Self.plainSwitch)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/live"] = (200, #"{"live":1}"#)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
        let v1 = TafsCloud.Version(n: 1, note: nil, by: "setup", created: Date(), live: false, draft: nil)

        let done = await model.useVersion(v1, of: id)
        XCTAssertTrue(done, model.versionErrors[id] ?? "")
        XCTAssertTrue(signedLive(signer.signed, "/v1/tafs/depl_1/versions/1/live"), "\(signer.signed)")
        XCTAssertTrue(StubProtocol.sent.filter { $0.url?.path.hasPrefix("/v1/me/agent-drafts") ?? false }.isEmpty)
        XCTAssertEqual(sent("POST", "/v1/tafs/depl_1/versions/1/live").count, 1)
        let header = sent("POST", "/v1/tafs/depl_1/versions/1/live").first?.value(forHTTPHeaderField: "KIFF-Device-Signature")
        XCTAssertTrue(header?.hasPrefix("t=") == true && header?.hasSuffix(",v1=signature") == true, header ?? "no signature")
        // The Card didn't change, but the version did (its schedule, its next run): the tafs are read again after it.
        let order = StubProtocol.sent.compactMap(\.url?.path)
        let live = try XCTUnwrap(order.lastIndex(of: "/v1/tafs/depl_1/versions/1/live"))
        XCTAssertTrue(order[live...].contains("/v1/home"), "\(order)")
    }

    /// A draft already claimed has its Cards: the switch is approved, not the draft again.
    func testAClaimedDraftIsNotConfirmedAgain() async throws {
        let signer = RecordingSigner()
        let (model, id) = await kiffModel(signer: signer)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/switch"] = (200, Self.begun)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_02"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"claimed","version":"v7"}"#)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/live"] = (200, #"{"live":2}"#)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
        let v2 = TafsCloud.Version(n: 2, note: nil, by: "setup", created: Date(), live: false, draft: "d_02")

        let done = await model.useVersion(v2, of: id, shownDraft: "v7")
        XCTAssertTrue(done, model.versionErrors[id] ?? "")
        XCTAssertTrue(signedLive(signer.signed, "/v1/tafs/depl_1/versions/2/live"), "\(signer.signed)")
        XCTAssertNotNil(sent("POST", "/v1/tafs/depl_1/versions/2/live").first?.value(forHTTPHeaderField: "KIFF-Device-Signature"))
        XCTAssertTrue(sent("POST", "/v1/me/agent-drafts/d_02/confirm").isEmpty)
    }

    /// Waits for the tap install to be on screen, then answers it.
    private func answerTap(_ model: AppModel, _ ok: Bool, file: StaticString = #filePath, line: UInt = #line) async throws -> AppModel.TapInstall {
        for _ in 0..<200 {
            if let asked = model.tapInstall {
                model.answerTapInstall(ok)
                return asked
            }
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        XCTFail("no tap install was asked", file: file, line: line)
        throw CancellationError()
    }

    /// A version tafs cloud says a plain tap installs: what it changes and its note are shown first, Install makes it live
    /// with no Face ID and nothing signed, and the POST goes unsigned (tafs cloud works the tap out again there).
    func testAWordsOnlyVersionInstallsOnATap() async throws {
        let signer = RecordingSigner()
        let (model, id) = await kiffModel(signer: signer)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/switch"] = (200, Self.tapSwitch)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/live"] = (200, #"{"live":1}"#)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
        let v1 = TafsCloud.Version(n: 1, note: "Asks for the order number first", by: "setup", created: Date(), live: false, draft: nil)

        async let done = model.useVersion(v1, of: id)
        let asked = try await answerTap(model, true)
        let installed = await done
        XCTAssertTrue(installed, model.versionErrors[id] ?? "")
        XCTAssertEqual(asked.n, 1)
        XCTAssertEqual(asked.message, Words.Version.tapWords + "\n\n" + Words.Version.numberNote(version: "1", note: "Asks for the order number first"))
        XCTAssertTrue(signer.signed.isEmpty, "no Face ID: \(signer.signed)")
        let live = sent("POST", "/v1/tafs/depl_1/versions/1/live")
        XCTAssertEqual(live.count, 1)
        XCTAssertNil(live.first?.value(forHTTPHeaderField: "KIFF-Device-Signature"))
        XCTAssertNil(model.tapInstall)
    }

    /// A tap install tafs cloud wants signed after all (the change moved since it was read: 403 `signature_required`):
    /// Face ID is asked once and the POST goes again, signed. Backing out of Face ID drops the switch and sends no
    /// second POST. Any other refusal says why, as before, and asks nothing.
    func testATapInstallTafsCloudWantsSignedIsSignedOnceAndSentAgainSigned() async throws {
        let wantsSigned = (403, #"{"code":"signature_required","error":"Install it from your device: this version asks for your screen lock. Nothing was installed."}"#)
        let signer = RecordingSigner()
        let (model, id) = await kiffModel(signer: signer)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/switch"] = (200, Self.tapSwitch)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/live"] = wantsSigned
        StubProtocol.thenRespond["POST /v1/tafs/depl_1/versions/1/live"] = ["POST /v1/tafs/depl_1/versions/1/live": (200, #"{"live":1}"#)]
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
        let v1 = TafsCloud.Version(n: 1, note: nil, by: "setup", created: Date(), live: false, draft: nil)

        async let done = model.useVersion(v1, of: id)
        _ = try await answerTap(model, true)
        let installed = await done
        XCTAssertTrue(installed, model.versionErrors[id] ?? "")
        XCTAssertTrue(signedLive(signer.signed, "/v1/tafs/depl_1/versions/1/live"), "\(signer.signed)")
        let live = sent("POST", "/v1/tafs/depl_1/versions/1/live")
        XCTAssertEqual(live.count, 2)
        XCTAssertNil(live.first?.value(forHTTPHeaderField: "KIFF-Device-Signature"), "the tap's own POST, unsigned")
        XCTAssertNotNil(live.last?.value(forHTTPHeaderField: "KIFF-Device-Signature"), "then signed, never unsigned again")

        // Backing out of Face ID: the switch is dropped, nothing is sent again.
        let (backing, other) = await kiffModel(signer: RefusingSigner())
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/switch"] = (200, Self.tapSwitch)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/live"] = wantsSigned
        StubProtocol.responses["DELETE /v1/tafs/depl_1/switching"] = (200, #"{"cancelled":true}"#)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
        async let backed = backing.useVersion(v1, of: other)
        _ = try await answerTap(backing, true)
        let wentLive = await backed
        XCTAssertFalse(wentLive)
        XCTAssertEqual(sent("POST", "/v1/tafs/depl_1/versions/1/live").count, 1, "no second POST")
        XCTAssertEqual(sent("DELETE", "/v1/tafs/depl_1/switching").count, 1)

        // Another refusal of the tap's POST: said as before, and Face ID isn't asked.
        let quiet = RecordingSigner()
        let (plain, third) = await kiffModel(signer: quiet)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/switch"] = (200, Self.tapSwitch)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/live"] = (403, #"{"code":"critical_key_required","error":"No."}"#)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
        async let refused = plain.useVersion(v1, of: third)
        _ = try await answerTap(plain, true)
        let notLive = await refused
        XCTAssertFalse(notLive)
        XCTAssertTrue(quiet.signed.isEmpty)
        XCTAssertEqual(sent("POST", "/v1/tafs/depl_1/versions/1/live").count, 1)
        XCTAssertNotNil(plain.versionErrors[third])
    }

    /// A view-only session (KIFF's `approval_mode: view`) installs nothing: a version tafs cloud would install on a tap
    /// begins no switch, asks nothing, sends no `…/live`, and says why in the view-only words.
    func testAViewOnlySessionInstallsNothingNotEvenOnATap() async throws {
        let signer = RecordingSigner()
        let (model, id) = await kiffModel(signer: signer, viewOnly: true)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/switch"] = (200, Self.tapSwitch)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/live"] = (200, #"{"live":1}"#)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
        let v1 = TafsCloud.Version(n: 1, note: nil, by: "setup", created: Date(), live: false, draft: nil)
        XCTAssertTrue(model.approvalViewOnly)

        let installed = await model.useVersion(v1, of: id)
        XCTAssertFalse(installed)
        XCTAssertNil(model.tapInstall, "no Install prompt")
        XCTAssertTrue(signer.signed.isEmpty)
        XCTAssertTrue(sent("POST", "/v1/tafs/depl_1/versions/1/switch").isEmpty, "no switch begun")
        XCTAssertTrue(sent("POST", "/v1/tafs/depl_1/versions/1/live").isEmpty)
        XCTAssertEqual(model.versionErrors[id], model.approvalKeyLostWords)

        // Nor does the switch every Install begins with (the taf page, the Dial, Setup, the setup chat): nothing is sent.
        let prepared = await model.prepareSwitch(v1, of: id)
        XCTAssertNil(prepared)
        XCTAssertTrue(sent("POST", "/v1/tafs/depl_1/versions/1/switch").isEmpty, "prepareSwitch sends nothing")
        XCTAssertEqual(model.versionErrors[id], model.approvalKeyLostWords)
        // And Versions offers no Install to it.
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let detail = try String(contentsOf: views.appendingPathComponent("TafDetailView.swift"), encoding: .utf8)
        let gate = try XCTUnwrap(detail.range(of: "if !model.approvalViewOnly {"))
        XCTAssertNotNil(detail.range(of: "Words.Version.installThis", range: gate.upperBound..<detail.endIndex))
    }

    /// Cancel on a tap install: nothing goes live, and the switch it began is dropped.
    func testCancelOnATapInstallDropsTheSwitch() async throws {
        let signer = RecordingSigner()
        let (model, id) = await kiffModel(signer: signer)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/switch"] = (200, Self.tapSwitch)
        StubProtocol.responses["DELETE /v1/tafs/depl_1/switching"] = (200, #"{"cancelled":true}"#)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
        let v1 = TafsCloud.Version(n: 1, note: nil, by: "setup", created: Date(), live: false, draft: nil)

        async let done = model.useVersion(v1, of: id)
        let asked = try await answerTap(model, false)
        let installed = await done
        XCTAssertFalse(installed)
        XCTAssertEqual(asked.message, Words.Version.tapWords, "no note, only what it changes")
        XCTAssertTrue(signer.signed.isEmpty)
        XCTAssertTrue(sent("POST", "/v1/tafs/depl_1/versions/1/live").isEmpty)
        XCTAssertEqual(sent("DELETE", "/v1/tafs/depl_1/switching").count, 1)
    }

    /// With no tap install on screen, an answer changes nothing and publishes nothing: the alert's binding answers false
    /// whenever SwiftUI resets it, and a publish then would redraw the screen under another alert as it presents.
    func testAnAnswerWithNoTapInstallPublishesNothing() async throws {
        let (model, _) = await kiffModel(signer: RecordingSigner())
        final class Count { var n = 0 }
        let published = Count()
        let watch = model.objectWillChange.sink { _ in published.n += 1 }
        model.answerTapInstall(false)
        model.answerTapInstall(true)
        watch.cancel()
        XCTAssertEqual(published.n, 0)
        XCTAssertNil(model.tapInstall)
    }

    /// `tap` only for a kind that widens nothing: a `tap` on `widen`, an unknown kind, `fingerprint` or no `change` at all
    /// asks Face ID and signs the POST, as before.
    func testOnlyAChangeThatWidensNothingInstallsOnATap() async throws {
        for change in [#","change":{"kind":"widen","changed":["tools"],"confirm":"tap"}"#, #","change":{"kind":"bigger","confirm":"tap"}"#,
                       #","change":{"kind":"words","confirm":"fingerprint"}"#, #","change":{"kind":7}"#, ""] {
            StubProtocol.sent = []
            let signer = RecordingSigner()
            let (model, id) = await kiffModel(signer: signer)
            StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/switch"] = (200, #"{"switching":{"n":1,"at":"2026-10-20T08:00:00Z"}"# + change + "}")
            StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/live"] = (200, #"{"live":1}"#)
            StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
            let v1 = TafsCloud.Version(n: 1, note: nil, by: "setup", created: Date(), live: false, draft: nil)
            let done = await model.useVersion(v1, of: id)
            XCTAssertTrue(done, change)
            XCTAssertNil(model.tapInstall, change)
            XCTAssertTrue(signedLive(signer.signed, "/v1/tafs/depl_1/versions/1/live"), change)
        }
    }

    /// `change` read leniently: the kinds that install on a tap, and a shape it can't read reads as widening, asking Face ID.
    func testAVersionChangeIsReadLeniently() throws {
        func change(_ json: String) throws -> TafsCloud.VersionChange {
            try KIFFClient.decoder.decode(TafsCloud.VersionChange.self, from: Data(json.utf8))
        }
        XCTAssertTrue(try change(#"{"kind":"words","changed":["instructions"],"confirm":"tap"}"#).installsOnTap)
        XCTAssertTrue(try change(#"{"kind":"narrow","changed":[],"confirm":"tap"}"#).installsOnTap)
        XCTAssertFalse(try change(#"{"kind":"widen","changed":["tools"],"confirm":"tap"}"#).installsOnTap)
        XCTAssertFalse(try change(#"{"kind":"words","confirm":"fingerprint"}"#).installsOnTap)
        let odd = try change(#"{"kind":1,"changed":"x","confirm":true}"#)
        XCTAssertEqual(odd, TafsCloud.VersionChange(kind: "widen", changed: [], confirm: "fingerprint"))
        XCTAssertEqual(AppModel.tapLine(TafsCloud.VersionChange(kind: "narrow", confirm: "tap")), Words.Version.tapNarrow)
        XCTAssertEqual(AppModel.tapLine(TafsCloud.VersionChange(kind: "words", confirm: "tap")), Words.Version.tapWords)
    }

    /// The POST that makes a version live, as the approval key signs it: its path, and a body that carries the check.
    func testTheLiveRequestCarriesTheCheck() throws {
        let cloud = TafsCloud(token: "t")
        let none = try cloud.liveRequest("depl_1", version: 2, check: nil)
        XCTAssertEqual(none.path, "/v1/tafs/depl_1/versions/2/live")
        XCTAssertTrue(none.body.isEmpty)
        let moved = TafsCloud.CheckMoved(tool: "list_invoices", grant: "grt_1", words: "Moves to Qonto")
        let with = try cloud.liveRequest("depl_1", version: 2, check: moved)
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: with.body) as? [String: [String: String]])
        XCTAssertEqual(body, ["check": ["tool": "list_invoices", "grant": "grt_1"]])
    }

    /// A signed install sends exactly the bytes the approval key signed, never encoded again: here bytes in an order
    /// JSONEncoder may not write, which must arrive as they are, with the signature.
    func testASignedInstallSendsTheBytesItSigned() async throws {
        let (model, _) = await kiffModel(signer: RecordingSigner())
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/live"] = (200, #"{"live":2}"#)
        StubProtocol.sent = []
        let bytes = Data(#"{"check":{"grant":"grt_1","tool":"list_invoices"}}"#.utf8)
        let signed = TafsCloud.SignedLive(path: "/v1/tafs/depl_1/versions/2/live", body: bytes, signature: "t=1,v1=sig")
        _ = try await model.cloud.makeLive("depl_1", version: 2, check: TafsCloud.CheckMoved(tool: "list_invoices", grant: "grt_1", words: "w"), signed: signed)
        let sentLive = try XCTUnwrap(sent("POST", "/v1/tafs/depl_1/versions/2/live").first)
        XCTAssertEqual(sentLive.value(forHTTPHeaderField: "KIFF-Device-Signature"), "t=1,v1=sig")
        let stream = try XCTUnwrap(sentLive.httpBody.map { InputStream(data: $0) } ?? sentLive.httpBodyStream)
        stream.open(); defer { stream.close() }
        var got = Data(); var buf = [UInt8](repeating: 0, count: 1024)
        while stream.hasBytesAvailable { let n = stream.read(&buf, maxLength: buf.count); if n <= 0 { break }; got.append(buf, count: n) }
        XCTAssertEqual(got, bytes)
    }

    /// A version that brings a Card with nothing shown: nothing begins, nothing is signed.
    func testNothingShownNothingSigned() async throws {
        let signer = RecordingSigner()
        let (model, id) = await kiffModel(signer: signer)
        let v2 = TafsCloud.Version(n: 2, note: nil, by: "setup", created: Date(), live: false, draft: "d_02")
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/switch"] = (200, Self.begun)
        let done = await model.useVersion(v2, of: id)
        XCTAssertFalse(done)
        XCTAssertTrue(signer.signed.isEmpty)
        XCTAssertTrue(sent("POST", "/v1/me/agent-drafts/d_02/confirm").isEmpty)
        XCTAssertTrue(sent("POST", "/v1/tafs/depl_1/versions/2/live").isEmpty)
    }

    /// The Card changed between the screen and the tap (kiff/tafs#115): the new one goes on
    /// screen, the switch is dropped, and nothing is signed or confirmed.
    func testACardChangedSinceShownIsNotSigned() async throws {
        let signer = RecordingSigner()
        let (model, id) = await kiffModel(signer: signer)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/switch"] = (200, Self.begun)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_02"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"draft","version":"v8"}"#)
        StubProtocol.responses["DELETE /v1/tafs/depl_1/switching"] = (200, #"{"cancelled":true}"#)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
        let v2 = TafsCloud.Version(n: 2, note: nil, by: "setup", created: Date(), live: false, draft: "d_02")

        let done = await model.useVersion(v2, of: id, shownDraft: "v7")
        XCTAssertFalse(done)
        XCTAssertTrue(signer.signed.isEmpty, "no Face ID over terms that weren't shown")
        XCTAssertTrue(sent("POST", "/v1/me/agent-drafts/d_02/confirm").isEmpty)
        XCTAssertEqual(sent("DELETE", "/v1/tafs/depl_1/switching").count, 1)
        XCTAssertEqual(model.changedVersionCards[id]?.version, "v8")
        XCTAssertTrue(model.versionErrors[id]?.contains("changed since it was shown") ?? false)
    }

    /// The Card a version brings reads now → after.
    func testAVersionsCardReadsNowAndAfter() async throws {
        let (model, id) = await kiffModel(signer: StubSigner())
        StubProtocol.responses["GET /v1/me/agent-drafts/d_02"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"draft","version":"v7","cards":[{"revises":"m_refund","current":{"grants":[{"action":"create_refund","per_action_max":[{"quantity":"sum(amount)","max":500,"unit":"EUR","scale":2}]}],"lines":["Refund a payment: up to €5 each"]},"grants":[{"action":"create_refund","per_action_max":[{"quantity":"sum(amount)","max":2000,"unit":"EUR","scale":2}]}],"lines":["Refund a payment: up to €20 each"]},{"grants":[{"action":"retrieve_charge"}],"lines":["Read a charge"]}]}"#)
        let v2 = TafsCloud.Version(n: 2, note: nil, by: "setup", created: Date(), live: false, draft: "d_02")
        let draft = await model.versionCard(v2, of: id)
        let cards = try XCTUnwrap(draft?.cards)
        XCTAssertEqual(cards.count, 2)
        XCTAssertEqual(cards[0].revises, "m_refund")
        XCTAssertEqual(cards[0].current?.lines, ["Refund a payment: up to €5 each"], "now, in KIFF's words")
        XCTAssertEqual(cards[0].lines, ["Refund a payment: up to €20 each"], "after, in KIFF's words")
        XCTAssertNil(cards[1].current, "a new Card has no now")
    }

    /// Coach's thread with one improvement result of Rae's, answered by tafs cloud with `answer`
    /// (none: not answered yet).
    private func coachThread(_ model: AppModel, answer: String?) async {
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":{"id":"taf-setup","name":"Coach","job":"setup","kiff_agent":"setup","status":"active","next_run":null,"last_run":null}}"#)
        let answered = answer.map { #","answer":\#($0)"# } ?? ""
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[{"at":"2026-10-31T10:00:06.000Z","session":"s1","run":"r1","seq":6,"component":{"type":"result","id":"v2","text":"Ready as version 2.","taf":{"agent":"rae-k3f9","name":"Rae","job":"refunds","improves":"depl_1","note":"Asks first.","draft":"d_02"}}\#(answered)}]}"#)
        await model.loadSetup()
    }

    /// An improvement's version is tafs cloud's: it makes it in the hand-over and answers the
    /// card with it (kiff/tafs#391). The phone makes none and nothing goes live; it reads the
    /// taf's Versions once, so the version is there to try.
    func testAnImprovementsVersionIsTafsCloudsAndThePhoneOnlyShowsIt() async throws {
        let (model, id) = await kiffModel(signer: StubSigner())
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
        StubProtocol.sent = []
        await coachThread(model, answer: #"{"state":"answered","by":"tafs cloud","outcome":{"version":2}}"#)
        XCTAssertEqual(model.setupThread.improvement("s1#v2"), .made(2))
        XCTAssertEqual(model.improvedTaf(model.setupThread.components[0].component), id)
        for _ in 0..<50 where model.versions[id] == nil { await Task.yield(); try await Task.sleep(nanoseconds: 20_000_000) }
        XCTAssertNotNil(model.versions[id], "the taf's Versions read again")
        await coachThread(model, answer: #"{"state":"answered","by":"tafs cloud","outcome":{"version":2}}"#)
        for _ in 0..<5 { await Task.yield() }
        XCTAssertEqual(sent("GET", "/v1/tafs/depl_1/versions").count, 1, "once per version made")
        XCTAssertTrue(sent("POST", "/v1/tafs/depl_1/versions").isEmpty, "the phone makes no version")
        XCTAssertTrue(sent("POST", "/v1/tafs").isEmpty, "an improvement never starts a new taf")
    }

    /// One tafs cloud couldn't make says why, as a new taf's hand-over does; one not yet
    /// answered is being prepared.
    func testAnImprovementTafsCloudCouldntMakeSaysWhyAndOneNotYetAnsweredIsPreparing() async throws {
        let (model, _) = await kiffModel(signer: StubSigner())
        await coachThread(model, answer: nil)
        XCTAssertEqual(model.setupThread.improvement("s1#v2"), .preparing)
        await coachThread(model, answer: #"{"state":"answered","by":"tafs cloud","outcome":{"failed":"You can't manage this taf's Cards."}}"#)
        XCTAssertEqual(model.setupThread.improvement("s1#v2"), .failed("You can't manage this taf's Cards."))
        XCTAssertEqual(SetupThread.notImproved("Refunds", "You can't manage this taf's Cards."), "Refunds' new version wasn't made: You can't manage this taf's Cards.")
        XCTAssertEqual(SetupThread.notImproved("Rae", "no draft"), "Rae's new version wasn't made: no draft.")
        XCTAssertTrue(sent("POST", "/v1/tafs/depl_1/versions").isEmpty)
    }

    /// The 755 retest: Coach's card in a new conversation had the id an earlier one had, and
    /// showed the earlier version. Two results under "result" each show their own.
    func testACardWithAnEarlierCardsIDShowsItsOwnVersion() async throws {
        let (model, _) = await kiffModel(signer: StubSigner())
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":{"id":"taf-setup","name":"Coach","job":"setup","kiff_agent":"setup","status":"active","next_run":null,"last_run":null}}"#)
        func result(_ at: String, _ session: String, _ draft: String, _ n: Int) -> String {
            #"{"at":"\#(at)","session":"\#(session)","run":"r","seq":1,"component":{"type":"result","id":"result","text":"x","taf":{"agent":"rae-k3f9","name":"Rae","job":"refunds","improves":"depl_1","note":"x","draft":"\#(draft)"}},"answer":{"state":"answered","by":"tafs cloud","outcome":{"version":\#(n)}}}"#
        }
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":["# + result("2026-10-31T10:00:00.000Z", "s1", "d_02", 2) + "," + result("2026-10-31T11:00:00.000Z", "s2", "d_03", 3) + "]}")
        await model.loadSetup()
        let refs = model.setupThread.components.map(\.ref)
        XCTAssertEqual(refs, ["s1#result", "s2#result"])
        XCTAssertEqual(model.setupThread.improvement(refs[0]), .made(2))
        XCTAssertEqual(model.setupThread.improvement(refs[1]), .made(3), "not the earlier card's version")
    }

    /// A Card reads as unchanged only when KIFF says its full terms are kept (kiff/tafs#138):
    /// the same lines aren't enough, since they leave terms out (policy, expiry, scopes).
    func testOnlyKIFFSaysACardIsUnchanged() throws {
        let terms = #""grants":[{"action":"refund","per_action_max":[{"quantity":"sum(amount)","max":500}]}],"current":{"grants":[{"action":"refund","per_action_max":[{"quantity":"sum(amount)","max":500}]}]}"#
        func card(_ extra: String) throws -> KIFFClient.DraftCard {
            try JSONDecoder().decode(KIFFClient.DraftCard.self, from: Data(#"{"id":"card_rae","revises":"card_rae",\#(extra)\#(terms)}"#.utf8))
        }
        XCTAssertTrue(try card(#""unchanged":true,"#).isUnchanged)
        XCTAssertFalse(try card("").isUnchanged, "the same lines alone read now → after")
        let fresh = try JSONDecoder().decode(KIFFClient.DraftCard.self, from: Data(#"{"id":"card_read","unchanged":true,"grants":[{"action":"retrieve_charge"}]}"#.utf8))
        XCTAssertFalse(fresh.isUnchanged, "a new Card isn't unchanged")
    }

    /// KIFF's draft has one Card per tool: three "A new Card" panels read as three Cards to
    /// approve (the owner's run). They show as one, each Card's lines together, where the first
    /// new Card is; a Card the draft changes keeps its own panel and place (Android 94).
    func testADraftsNewCardsShowAsOneAndAChangedCardAlone() throws {
        let d = try JSONDecoder().decode(KIFFClient.AgentDraft.self, from: Data(#"""
        {"id":"d","agent_id":"a1","status":"draft","version":"v2","cards":[
          {"lines":["Read your emails"]},
          {"revises":"c1","current":{"lines":["Read Stripe payments"]},"lines":["Read and refund Stripe payments"]},
          {"lines":["Draft replies"]},
          {"lines":["Read your emails","Label emails"]}]}
        """#.utf8))
        let shown = DraftCardsView.shown(d)
        XCTAssertEqual(shown.count, 2, "one header for the three new Cards, and the changed one")
        XCTAssertEqual(shown[0], .new(lines: ["Read your emails", "Draft replies", "Read your emails", "Label emails"]),
                       "each Card's lines together; a line is never dropped for being on an earlier Card")
        guard case .one(let changed, let lines) = shown[1] else { return XCTFail("the changed Card alone") }
        XCTAssertEqual(changed.revises, "c1")
        XCTAssertEqual(lines, ["Read and refund Stripe payments"])

        // Only new Cards: one header, every line.
        let fresh = try JSONDecoder().decode(KIFFClient.AgentDraft.self, from: Data(#"""
        {"id":"d","agent_id":"a1","status":"draft","version":"v1","cards":[{"lines":["a"]},{"lines":["b"]},{"lines":["c"]}]}
        """#.utf8))
        XCTAssertEqual(DraftCardsView.shown(fresh), [.new(lines: ["a", "b", "c"])])

        // A draft with no new Card shows each as it was.
        let revision = try JSONDecoder().decode(KIFFClient.AgentDraft.self, from: Data(#"""
        {"id":"d","agent_id":"a1","status":"draft","version":"v3","cards":[{"revises":"c1","current":{"lines":["a"]},"lines":["b"]}]}
        """#.utf8))
        let one = DraftCardsView.shown(revision)
        XCTAssertEqual(one.count, 1)
        guard case .one = try XCTUnwrap(one.first) else { return XCTFail("a changed Card alone") }
    }

    /// A Card's total names no tool ("20 calls a day"): two new Cards with the same total each
    /// show it after their own tool, so the second tool never reads as unlimited before Face ID.
    /// A Card exactly like an earlier one shows once.
    func testANewCardsTotalIsShownForEachCardThatHasIt() throws {
        let d = try JSONDecoder().decode(KIFFClient.AgentDraft.self, from: Data(#"""
        {"id":"d","agent_id":"a1","status":"draft","version":"v1","cards":[
          {"lines":["Refund a payment","20 calls a day"]},
          {"lines":["Send an email","20 calls a day"]},
          {"lines":["Refund a payment","20 calls a day"]}]}
        """#.utf8))
        XCTAssertEqual(DraftCardsView.shown(d), [.new(lines: ["Refund a payment", "20 calls a day", "Send an email", "20 calls a day"])])
        // No KIFF lines: nothing is drawn for the Cards, never lines the app makes from their grants and totals.
        let unworded = try JSONDecoder().decode(KIFFClient.AgentDraft.self, from: Data(#"""
        {"id":"d","agent_id":"a1","status":"draft","version":"v1","cards":[
          {"grants":[{"action":"refund","title":"Refund a payment"}],"aggregates":[{"quantity":"count","limit":20,"window":"day"}]},
          {"grants":[{"action":"send_email","title":"Send an email"}],"aggregates":[{"quantity":"count","limit":20,"window":"day"}]}]}
        """#.utf8))
        XCTAssertEqual(DraftCardsView.shown(unworded), [.new(lines: [])])
    }

    /// A connection none of whose tools is on the taf's Card any more is left over
    /// (kiff/tafs#138): the owner's broken read_payment after version 3 moved its Card to
    /// read_payment_by_id. One with a tool still on the Card isn't, and nothing is said
    /// before the Card is read.
    func testAConnectionTheCardNoLongerUsesIsLeftOver() {
        let card = ["create_refund", "read_payment_by_id", "list_stripe_accounts"]
        XCTAssertTrue(AppModel.leftOver(tools: ["read_payment"], onCard: card))
        XCTAssertFalse(AppModel.leftOver(tools: ["read_payment_by_id", "list_stripe_accounts"], onCard: card))
        XCTAssertFalse(AppModel.leftOver(tools: ["create_refund", "read_payment"], onCard: card), "one tool still on the Card")
        XCTAssertFalse(AppModel.leftOver(tools: ["read_payment"], onCard: []), "the Card not read yet")
    }

    /// Going back to a version that didn't hold a Card (kiff/tafs#107): KIFF's restore draft
    /// lists it as retired, with its terms now, and the sheet reads them as it does a Card.
    func testARestoreDraftReadsTheCardsItRetires() throws {
        let json = #"{"id":"drf_restore1","agent_id":"rae-k3f9","status":"draft","version":"v9","revision":true,"cards":[{"id":"card_rae","revises":"card_rae","grants":[{"action":"refund","per_action_max":[{"quantity":"sum(amount)","max":500}]}],"current":{"grants":[{"action":"refund","per_action_max":[{"quantity":"sum(amount)","max":1000}]}]}}],"retires":[{"id":"card_read","revision":2,"current":{"grants":[{"action":"retrieve_charge"}],"aggregates":[{"quantity":"count","limit":200,"window":"calendar_day"}],"lines":["Read a charge","200 a day"]}}]}"#
        let d = try JSONDecoder().decode(KIFFClient.AgentDraft.self, from: Data(json.utf8))
        let retired = try XCTUnwrap(d.retires?.first)
        XCTAssertEqual(retired.id, "card_read")
        XCTAssertEqual(retired.current?.lines, ["Read a charge", "200 a day"], "its terms now, in KIFF's words, to read before confirming")
        // A draft from before retires decodes with none.
        let plain = try JSONDecoder().decode(KIFFClient.AgentDraft.self, from: Data(#"{"id":"d","agent_id":"a","status":"draft","version":"v"}"#.utf8))
        XCTAssertNil(plain.retires)
    }

    /// Going back (kiff/tafs#122): tafs cloud prepares a draft restoring the Cards the
    /// version ran under; the owner reads that one, and Face ID confirms exactly it.
    func testGoingBackReadsAndConfirmsTheRestoreDraft() async throws {
        let signer = RecordingSigner()
        let (model, id) = await kiffModel(signer: signer)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/switch"] = (200, #"{"switching":{"n":1,"draft":"drf_restore1","at":"2026-10-20T08:00:00Z"}}"#)
        StubProtocol.responses["GET /v1/me/agent-drafts/drf_restore1"] = (200, #"{"id":"drf_restore1","agent_id":"rae-k3f9","status":"draft","version":"v9","revision":true}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts/drf_restore1/confirm"] = (200, #"{"id":"drf_restore1","agent_id":"rae-k3f9","status":"confirmed","version":"v9"}"#)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/live"] = (200, #"{"live":1}"#)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
        let v1 = TafsCloud.Version(n: 1, note: nil, by: "setup", created: Date(), live: false, draft: nil)

        let sw = await model.prepareSwitch(v1, of: id)
        XCTAssertEqual(sw?.draft, "drf_restore1")
        let shown = await model.versionCard(v1, of: id)
        XCTAssertEqual(shown?.id, "drf_restore1", "the sheet reads the draft the switch waits for")
        let done = await model.useVersion(v1, of: id, shownDraft: shown?.version)
        XCTAssertTrue(done, model.versionErrors[id] ?? "")
        // One Face ID signs exactly the restore draft shown; its confirmation then signs
        // KIFF's request (signConfirmed, no second Face ID): the signer records both.
        XCTAssertEqual(signer.signed.count, 2, "\(signer.signed)")
        XCTAssertEqual(signer.signed.first, "tafs.cards.v1|t_01|drf_restore1|v9")
        XCTAssertTrue(signer.signed.last?.hasPrefix("kiff.request.v1\nt_01\nPOST\n/v1/me/agent-drafts/drf_restore1/confirm\n") ?? false, "\(signer.signed)")
        XCTAssertEqual(sent("POST", "/v1/me/agent-drafts/drf_restore1/confirm").count, 1)
    }

    /// A run in the way of an install is named, with one step that stops it and installs
    /// (kiff/tafs#206).
    func testARunInTheWayIsNamedAndStoppedInOneStep() async throws {
        let (model, id) = await kiffModel(signer: StubSigner())
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/switch"] = (409, #"{"error":"a run of this agent is going or waiting on its owner","blocking":[{"run":"r1","session":"s1","status":"PAUSED","trigger":"owner"}],"words":"Version 2 can't go live while a task waits on your answer. Stop it and install, or wait until it's done."}"#)
        let v2 = TafsCloud.Version(n: 2, note: nil, by: "setup", created: Date(), live: false, draft: "d_02")
        let blocked = await model.prepareSwitch(v2, of: id)
        XCTAssertNil(blocked)
        XCTAssertEqual(model.blockedInstalls[id], 2)
        XCTAssertEqual(model.versionErrors[id], "Version 2 can't go live while a task waits on your answer. Stop it and install, or wait until it's done.")

        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/switch"] = (200, Self.begun)
        let sw = await model.prepareSwitch(v2, of: id, stopBlocking: true)
        XCTAssertNotNil(sw)
        let body = try XCTUnwrap(sent("POST", "/v1/tafs/depl_1/versions/2/switch").last?.httpBody)
        XCTAssertEqual(try JSONSerialization.jsonObject(with: body) as? [String: Bool], ["redraft": false, "stop_blocking": true])
        XCTAssertNil(model.blockedInstalls[id])
        XCTAssertNil(model.versionErrors[id])
    }

    /// KIFF refuses a Card that went stale at confirm: the owner is asked to draft it again.
    func testAStaleCardIsDraftedAgain() async throws {
        let (model, id) = await kiffModel(signer: StubSigner())
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/switch"] = (200, Self.begun)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_02"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"draft","version":"v7"}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts/d_02/confirm"] = (409, #"{"error":"the agent's Cards changed since this draft was made; draft it again","reason":"card_revised"}"#)
        let v2 = TafsCloud.Version(n: 2, note: nil, by: "setup", created: Date(), live: false, draft: "d_02")
        let done = await model.useVersion(v2, of: id, shownDraft: "v7")
        XCTAssertFalse(done)
        XCTAssertEqual(model.staleVersionCards[id], 2)
        XCTAssertTrue(model.versionErrors[id]?.contains("Draft it again") ?? false)

        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/switch"] = (200, #"{"switching":{"n":2,"draft":"drf_again1","at":"2026-10-20T08:00:00Z"}}"#)
        let again = await model.prepareSwitch(v2, of: id, redraft: true)
        XCTAssertEqual(again?.draft, "drf_again1")
        let body = try XCTUnwrap(sent("POST", "/v1/tafs/depl_1/versions/2/switch").last?.httpBody)
        XCTAssertEqual(try JSONSerialization.jsonObject(with: body) as? [String: Bool], ["redraft": true, "stop_blocking": false])
        XCTAssertNil(model.staleVersionCards[id])
    }

    /// Another conflict at confirm isn't a stale Card: only KIFF's reason card_revised offers
    /// to draft it again, not the words of its message.
    func testAnotherConflictAtConfirmIsntAStaleCard() async throws {
        let (model, id) = await kiffModel(signer: StubSigner())
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/switch"] = (200, Self.begun)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_02"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"draft","version":"v7"}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts/d_02/confirm"] = (409, #"{"error":"the agent's Cards changed since this draft was made; draft it again"}"#)
        let v2 = TafsCloud.Version(n: 2, note: nil, by: "setup", created: Date(), live: false, draft: "d_02")
        let done = await model.useVersion(v2, of: id, shownDraft: "v7")
        XCTAssertFalse(done)
        XCTAssertNil(model.staleVersionCards[id])
        XCTAssertTrue(model.versionErrors[id]?.contains("didn't finish") ?? false)
    }

    /// No Card to change, and the owner backs out at Face ID: the switch it began is dropped.
    func testBackingOutOfAPlainSwitchDropsIt() async throws {
        let (model, id) = await kiffModel(signer: BackingOutSigner())
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/switch"] = (200, Self.plainSwitch)
        StubProtocol.responses["DELETE /v1/tafs/depl_1/switching"] = (200, #"{"cancelled":true}"#)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
        let v1 = TafsCloud.Version(n: 1, note: nil, by: "setup", created: Date(), live: false, draft: nil)
        let done = await model.useVersion(v1, of: id)
        XCTAssertFalse(done)
        XCTAssertEqual(sent("DELETE", "/v1/tafs/depl_1/switching").count, 1)
        XCTAssertTrue(sent("POST", "/v1/tafs/depl_1/versions/1/live").isEmpty)
    }

    /// The owner backs out at Face ID: the switch is dropped, so the taf runs again, and
    /// nothing reaches KIFF.
    func testBackingOutAtFaceIDDropsTheSwitch() async throws {
        let (model, id) = await kiffModel(signer: BackingOutSigner())
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/switch"] = (200, Self.begun)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_02"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"draft","version":"v7"}"#)
        StubProtocol.responses["DELETE /v1/tafs/depl_1/switching"] = (200, #"{"cancelled":true}"#)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
        let v2 = TafsCloud.Version(n: 2, note: nil, by: "setup", created: Date(), live: false, draft: "d_02")

        let done = await model.useVersion(v2, of: id, shownDraft: "v7")
        XCTAssertFalse(done)
        XCTAssertEqual(sent("DELETE", "/v1/tafs/depl_1/switching").count, 1)
        XCTAssertTrue(sent("POST", "/v1/me/agent-drafts/d_02/confirm").isEmpty)
        XCTAssertTrue(sent("POST", "/v1/tafs/depl_1/versions/2/live").isEmpty)
        XCTAssertNil(model.switches[id])
    }

    /// KIFF doesn't confirm the Card: the switch stays begun (the taf doesn't run), and the
    /// page says it didn't finish, to finish or cancel.
    func testASwitchThatStopsHalfWayStaysToFinish() async throws {
        let (model, id) = await kiffModel(signer: StubSigner())
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/switch"] = (200, Self.begun)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_02"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"draft","version":"v7"}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts/d_02/confirm"] = (502, #"{"error":"try again"}"#)
        let v2 = TafsCloud.Version(n: 2, note: nil, by: "setup", created: Date(), live: false, draft: "d_02")

        let done = await model.useVersion(v2, of: id, shownDraft: "v7")
        XCTAssertFalse(done)
        XCTAssertEqual(model.switches[id]?.n, 2)
        XCTAssertTrue(model.versionErrors[id]?.contains("didn't finish") ?? false, model.versionErrors[id] ?? "")
        XCTAssertTrue(sent("POST", "/v1/tafs/depl_1/versions/2/live").isEmpty)
        XCTAssertTrue(sent("DELETE", "/v1/tafs/depl_1/switching").isEmpty, "a Card that may be confirmed is never dropped from here")
    }

    /// A run of the taf is going: the switch doesn't begin, and Face ID isn't asked.
    func testNoSwitchWhileARunGoes() async throws {
        let signer = RecordingSigner()
        let (model, id) = await kiffModel(signer: signer)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/switch"] = (409, #"{"error":"a run of this agent is going or waiting on its owner: answer it, stop it or let it finish, then switch"}"#)
        let v2 = TafsCloud.Version(n: 2, note: nil, by: "setup", created: Date(), live: false, draft: "d_02")

        let done = await model.useVersion(v2, of: id, shownDraft: "v7")
        XCTAssertFalse(done)
        XCTAssertTrue(signer.signed.isEmpty)
        XCTAssertTrue(model.versionErrors[id]?.contains("answer it, stop it or let it finish") ?? false)
    }

    /// tafs cloud refuses the switch while the Card isn't confirmed: the page says so.
    func testARefusedSwitchSaysWhy() async throws {
        let (model, id) = await kiffModel(signer: StubSigner())
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/switch"] = (200, Self.plainSwitch)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/live"] = (409, #"{"error":"confirm this version's Card first"}"#)
        let v1 = TafsCloud.Version(n: 1, note: nil, by: "setup", created: Date(), live: false, draft: nil)
        let done = await model.useVersion(v1, of: id)
        XCTAssertFalse(done)
        XCTAssertTrue(model.versionErrors[id]?.contains("confirm this version's Card first") ?? false)
    }

    func testTheLiveVersionIsNotSwitchedAgain() async throws {
        let signer = RecordingSigner()
        let (model, id) = await kiffModel(signer: signer)
        let live = TafsCloud.Version(n: 1, note: nil, by: "setup", created: Date(), live: true, draft: nil)
        let done = await model.useVersion(live, of: id)
        XCTAssertFalse(done)
        XCTAssertTrue(signer.signed.isEmpty)
    }
}

/// The owner backs out at the Face ID prompt.
struct BackingOutSigner: ApprovalSigning {
    struct Cancelled: Error {}
    var publicKeyDER: Data { Data([0x30, 0x59]) }
    func sign(_ message: Data, reason: String) async throws -> String { throw Cancelled() }
    func signConfirmed(_ message: Data) throws -> String { throw Cancelled() }
}
