import XCTest
@testable import Tafs

/// Trying a version (kiff/tafs#173): one Face ID confirms its Card in KIFF as a trial, the
/// trial is its own entry with its own chat, and it ends on Install or Go back.
@MainActor
final class TrialTests: XCTestCase {
    override func tearDown() {
        Keychain.delete(AppModel.tokenAccount)
        Keychain.delete(AppModel.tenantAccount)
        Keychain.delete(AppModel.keyedAccount)
        super.tearDown()
    }

    private static let openTrial = #"{"id":"tr_1","n":2,"draft":"d_02","started":"2026-10-21T09:00:00Z","used":"2026-10-21T09:00:00Z"}"#
    private static let ended = #"{"started":"2026-10-21T09:00:00Z","ended":"2026-10-21T10:00:00Z","why":"back","calls":3,"held":1,"refused":0}"#
    private static let v2 = TafsCloud.Version(n: 2, note: "Asks for the order number first", by: "setup", created: Date(), live: false, draft: "d_02")

    /// A model signed in on this phone (account t_01) whose one taf is Rae, depl_1 on tafs
    /// cloud; with `trial`, Rae has that trial open in the home list.
    private func kiffModel(signer: ApprovalSigning, trial: String? = nil) async -> (AppModel, UUID) {
        StubProtocol.responses = [:]
        StubProtocol.sent = []
        StubProtocol.thenRespond = [:]
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let kiff = KIFFClient(baseURL: URL(string: "https://api.test")!, session: session)
        let cloud = TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session)
        let model = AppModel(signer: signer, kiff: kiff, cloud: cloud)
        let rae = trial.map { HomeJSON.rae.replacingOccurrences(of: #""waiting":0,"#, with: #""waiting":0,"trial":\#($0),"#) } ?? HomeJSON.rae
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([rae]))
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[{"id":"depl_1","name":"Rae","job":"refunds","kiff_agent":"rae-k3f9","status":"active"}]}"#)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, #"{"versions":[]}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        return (model, try! XCTUnwrap(model.tafs.first { $0.name == "Rae" }?.id))
    }

    private func sent(_ method: String, _ path: String) -> [URLRequest] {
        StubProtocol.sent.filter { $0.httpMethod == method && $0.url?.path == path }
    }

    private func body(_ request: URLRequest?) -> [String: Any] {
        guard let data = request?.httpBody, let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return [:] }
        return json
    }

    /// Start trying: the draft shown is the one Face ID signs, KIFF confirms it as a trial,
    /// and only once KIFF says "trying" does the trial open, as its own entry.
    func testStartingATrialConfirmsItsCardAsATrialThenOpensIt() async throws {
        let signer = RecordingSigner()
        let (model, id) = await kiffModel(signer: signer)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/try"] = (200, #"{"draft":"d_02"}"#)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_02"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"draft","version":"v7"}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts/d_02/confirm"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"trying","version":"v7"}"#)
        StubProtocol.responses["PUT /v1/tafs/depl_1/trial"] = (200, #"{"trial":\#(Self.openTrial)}"#)

        let chat = await model.startTrying(Self.v2, of: id, shownDraft: "v7")
        let chatID = try XCTUnwrap(chat, model.trialErrors[id] ?? "")
        XCTAssertEqual(signer.signed.first, "tafs.trial.v1|t_01|d_02|v7")
        let confirm = try XCTUnwrap(sent("POST", "/v1/me/agent-drafts/d_02/confirm").first)
        XCTAssertNotNil(confirm.value(forHTTPHeaderField: "KIFF-Device-Signature"))
        XCTAssertEqual(body(confirm)["as"] as? String, "trial")
        XCTAssertEqual(body(sent("PUT", "/v1/tafs/depl_1/trial").first)["draft"] as? String, "d_02")
        XCTAssertEqual(model.openTrials[id]?.n, 2)
        XCTAssertEqual(model.tafOfTrialChat(chatID), id)
        // Labelled from what tafs cloud sends, with its own fallback (kiff/tafs#247).
        XCTAssertEqual(model.taf(chatID)?.name, "Rae · v2")
        XCTAssertEqual(model.taf(chatID)?.badge, "Trial")
        XCTAssertEqual(model.taf(chatID)?.now.hasPrefix("Trying version 2"), true)
        XCTAssertNil(model.kiff.setupSigner)
    }

    /// A KIFF that doesn't answer "trying" never opens a trial: nothing would run under it.
    func testATrialKIFFDidntStartIsNotOpened() async throws {
        let (model, id) = await kiffModel(signer: RecordingSigner())
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/try"] = (200, #"{"draft":"d_02"}"#)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_02"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"draft","version":"v7"}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts/d_02/confirm"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"confirmed","version":"v7"}"#)

        let chat = await model.startTrying(Self.v2, of: id, shownDraft: "v7")
        XCTAssertNil(chat)
        XCTAssertTrue(sent("PUT", "/v1/tafs/depl_1/trial").isEmpty)
        XCTAssertNil(model.openTrials[id])
        XCTAssertTrue(model.trialErrors[id]?.contains("didn't start a trial") ?? false)
    }

    /// Terms changed since shown: nothing is signed, and the new ones go on screen.
    func testATrialCardChangedSinceShownIsNotSigned() async throws {
        let signer = RecordingSigner()
        let (model, id) = await kiffModel(signer: signer)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/try"] = (200, #"{"draft":"d_02"}"#)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_02"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"draft","version":"v8"}"#)

        let chat = await model.startTrying(Self.v2, of: id, shownDraft: "v7")
        XCTAssertNil(chat)
        XCTAssertTrue(signer.signed.isEmpty)
        XCTAssertTrue(sent("POST", "/v1/me/agent-drafts/d_02/confirm").isEmpty)
        XCTAssertEqual(model.changedVersionCards[id]?.version, "v8")
    }

    /// The home list brings an open trial: its chat is the trial's own, and its messages and
    /// thread go to the trial's routes, never the taf's live chat.
    func testATrialsChatGoesToTheTrial() async throws {
        let (model, id) = await kiffModel(signer: StubSigner(), trial: Self.openTrial)
        let chat = try XCTUnwrap(model.trialChat(of: id))
        StubProtocol.responses["POST /v1/tafs/depl_1/trial/messages"] = (200, #"{"session":"sess_t","run":"run_t","trial":\#(Self.openTrial)}"#)
        StubProtocol.responses["GET /v1/tafs/depl_1/trial/conversation"] = (200, #"{"messages":[{"at":"2026-10-21T09:01:00Z","from":"owner","text":"Refund ch_1.","session":"sess_t"}],"working":{"session":"sess_t","run":"run_t"}}"#)

        let sentOK = await model.sendChat("Refund ch_1.", to: chat)
        XCTAssertTrue(sentOK, model.chatErrors[chat] ?? "")
        XCTAssertEqual(sent("POST", "/v1/tafs/depl_1/trial/messages").count, 1)
        XCTAssertTrue(sent("POST", "/v1/tafs/depl_1/messages").isEmpty, "nothing went to the live chat")
        XCTAssertTrue(sent("POST", "/v1/tafs/depl_1/messages/stream").isEmpty)
        XCTAssertEqual(sent("GET", "/v1/tafs/depl_1/trial/conversation").count, 1)
        XCTAssertNil(model.chats[id], "the taf's own chat is untouched")
    }

    /// Go back: no Face ID; the phone ends the trial's Card in KIFF itself, signed, then
    /// tafs cloud records it (kiff/tafs#247), and its entry and chat leave the app.
    func testGoingBackEndsTheTrialWithoutFaceID() async throws {
        let signer = RecordingSigner()
        let (model, id) = await kiffModel(signer: signer, trial: Self.openTrial)
        let chat = try XCTUnwrap(model.trialChat(of: id))
        StubProtocol.responses["DELETE /v1/me/agent-drafts/d_02/trial"] = (200, #"{"status":"ended","calls":3,"held":1,"refused":0}"#)
        StubProtocol.responses["DELETE /v1/tafs/depl_1/trial"] = (200, #"{"ended":\#(Self.ended)}"#)

        let done = await model.goBackFromTrial(id)
        XCTAssertTrue(done, model.trialErrors[id] ?? "")
        XCTAssertTrue(signer.reusedUnlock.isEmpty, "no Face ID was asked")
        let end = try XCTUnwrap(sent("DELETE", "/v1/me/agent-drafts/d_02/trial").first, "the phone ends it in KIFF")
        XCTAssertNotNil(end.value(forHTTPHeaderField: "KIFF-Device-Signature"))
        XCTAssertEqual(sent("DELETE", "/v1/tafs/depl_1/trial").count, 1)
        XCTAssertNil(model.kiff.setupSigner)
        XCTAssertNil(model.openTrials[id])
        XCTAssertNil(model.trialChat(of: id))
        XCTAssertNil(model.taf(chat))
    }

    /// A trial KIFF had ended already (404 or 409) still goes back: tafs cloud records it.
    func testGoingBackFromATrialKIFFEndedAlreadyStillEndsIt() async throws {
        let (model, id) = await kiffModel(signer: RecordingSigner(), trial: Self.openTrial)
        StubProtocol.responses["DELETE /v1/me/agent-drafts/d_02/trial"] = (409, #"{"error":"not trying"}"#)
        StubProtocol.responses["DELETE /v1/tafs/depl_1/trial"] = (200, #"{"ended":\#(Self.ended)}"#)
        let done = await model.goBackFromTrial(id)
        XCTAssertTrue(done, model.trialErrors[id] ?? "")
        XCTAssertNil(model.openTrials[id])
    }

    /// Install: one Face ID confirms the trial's Card live, then tafs cloud makes it live.
    func testInstallingConfirmsTheCardLiveThenEndsTheTrial() async throws {
        let signer = RecordingSigner()
        let (model, id) = await kiffModel(signer: signer, trial: Self.openTrial)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_02"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"trying","version":"v7"}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts/d_02/confirm"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"confirmed","version":"v7"}"#)
        StubProtocol.responses["POST /v1/tafs/depl_1/trial/install"] = (200, #"{"live":2,"ended":\#(Self.ended.replacingOccurrences(of: "back", with: "installed"))}"#)

        let done = await model.installTrial(id, shownDraft: "v7")
        XCTAssertTrue(done, model.trialErrors[id] ?? "")
        XCTAssertEqual(signer.signed.first, "tafs.cards.v1|t_01|d_02|v7")
        let confirm = try XCTUnwrap(sent("POST", "/v1/me/agent-drafts/d_02/confirm").first)
        XCTAssertNil(body(confirm)["as"], "Install confirms it live, not as a trial")
        let order = StubProtocol.sent.compactMap(\.url?.path)
        XCTAssertLessThan(try XCTUnwrap(order.firstIndex(of: "/v1/me/agent-drafts/d_02/confirm")),
                          try XCTUnwrap(order.firstIndex(of: "/v1/tafs/depl_1/trial/install")), "the Card first, then live")
        XCTAssertNil(model.openTrials[id])
    }

    /// Install signs only the version of the try's Card that its question drew: one that moved since it was drawn, or a
    /// question that drew none, signs nothing, sends nothing, keeps the try open and says why. The question draws KIFF's draft.
    func testInstallSignsOnlyTheCardItsQuestionDrew() async throws {
        let signer = RecordingSigner()
        let (model, id) = await kiffModel(signer: signer, trial: Self.openTrial)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_02"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"trying","version":"v8"}"#)
        let drawn = await model.trialInstallDraft(id)
        XCTAssertEqual(drawn?.version, "v8", "the question draws the Card as KIFF holds it now")

        for shown in ["v7", nil] as [String?] {
            let done = await model.installTrial(id, shownDraft: shown)
            XCTAssertFalse(done, "\(shown ?? "none") drawn, v8 held")
            XCTAssertTrue(signer.signed.isEmpty, "nothing signed: \(signer.signed)")
            XCTAssertTrue(sent("POST", "/v1/me/agent-drafts/d_02/confirm").isEmpty)
            XCTAssertTrue(sent("POST", "/v1/tafs/depl_1/trial/install").isEmpty)
            XCTAssertNotNil(model.openTrials[id], "the try stays open")
            XCTAssertEqual(model.trialErrors[id], Words.Version.outOfDateCard, "and says why")
        }
        let view = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/Views/TrialViews.swift"), encoding: .utf8)
        XCTAssertTrue(view.contains("if await model.installTrial(tafID, shownDraft: shown) {"), "the sheet signs what it drew")
        XCTAssertTrue(view.contains("                        DraftCardsView(draft: draft)\n"), "and draws it")
    }

    // MARK: A trial with no Card of its own (a taf that works only from its doors)

    private static let cardlessTrial = #"{"id":"tr_1","n":2,"draft":"","session":"sess_t","started":"2026-10-21T09:00:00Z","used":"2026-10-21T09:00:00Z","cardless":true,"words":["Version 2 runs with no Card of its own while you try it.","KIFF refuses every action it tries, and nothing is sent."]}"#
    private static let cardlessTry = #"{"draft":null,"cardless":true,"words":["Version 2 runs with no Card of its own while you try it.","KIFF refuses every action it tries, and nothing is sent."]}"#
    private static let emptyBodyHash = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"

    private static func contract() throws -> [String: Any] {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("contracts/taf-try-cardless.json")
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
        return try XCTUnwrap(json["answer"] as? [String: Any])
    }

    /// tafs cloud's own answers (contracts/taf-try-cardless.json): Try's `draft: null, cardless: true` with its lines,
    /// and the trial it opens with no draft, read as a trial with no Card.
    func testTheCardlessContractReadsAsATrialWithNoCard() throws {
        let answer = try Self.contract()
        let tryData = try JSONSerialization.data(withJSONObject: try XCTUnwrap(answer["try"]))
        let (read, moved) = try TafsCloud.trialTry(tryData)
        guard case .cardless(let words) = read else { return XCTFail("\(read)") }
        XCTAssertEqual(words.count, 4)
        XCTAssertEqual(words.first, "Version 2 runs with no Card of its own while you try it.")
        XCTAssertNil(read.draft)
        XCTAssertNil(moved)
        let trialData = try JSONSerialization.data(withJSONObject: try XCTUnwrap((answer["trial"] as? [String: Any])?["trial"]))
        let trial = try KIFFClient.decoder.decode(TafsCloud.OpenTrial.self, from: trialData)
        XCTAssertTrue(trial.isCardless)
        XCTAssertEqual(trial.words?.count, 4)
        XCTAssertEqual(trial.draft, "")
    }

    /// The empty chat says what a trial does (the owner's (A), 9 Dec): with a Card of its own, its allowed steps really
    /// happen and a step that would ask isn't done and says so; with none, KIFF refuses everything; a live taf keeps its line.
    func testTheEmptyChatSaysWhatATrialDoes() throws {
        let withCard = try KIFFClient.decoder.decode(TafsCloud.OpenTrial.self, from: Data(Self.openTrial.utf8))
        let cardless = try KIFFClient.decoder.decode(TafsCloud.OpenTrial.self, from: Data(Self.openTrial.replacingOccurrences(of: #""draft":"d_02""#, with: #""draft":"""#).utf8))
        XCTAssertTrue(cardless.isCardless)
        XCTAssertEqual(TafChatView.emptyLine(trial: withCard, taf: "Refunds"), Words.Chat.emptyTrial(taf: "Refunds"))
        XCTAssertEqual(TafChatView.emptyLine(trial: cardless, taf: "Refunds"), Words.Chat.emptyCardless(taf: "Refunds"))
        XCTAssertEqual(TafChatView.emptyLine(trial: nil, taf: "Refunds"), Words.Chat.emptyNamed(taf: "Refunds"))
        XCTAssertNotEqual(Words.Chat.emptyTrial(taf: "Refunds"), Words.Chat.emptyNamed(taf: "Refunds"))
    }

    /// No Card only as tafs cloud says it: a draft is a draft, and a draft missing without `cardless: true` is an answer
    /// this app can't read, never a trial with no Card.
    func testTryIsCardlessOnlyAsTafsCloudSaysIt() throws {
        XCTAssertEqual(try TafsCloud.trialTry(Data(#"{"draft":"d_02"}"#.utf8)).answer, .draft("d_02"))
        XCTAssertEqual(try TafsCloud.trialTry(Data(#"{"draft":"d_02","cardless":true}"#.utf8)).answer, .draft("d_02"))
        XCTAssertThrowsError(try TafsCloud.trialTry(Data(#"{"draft":null}"#.utf8)))
        XCTAssertThrowsError(try TafsCloud.trialTry(Data(#"{}"#.utf8)))
        XCTAssertThrowsError(try TafsCloud.trialTry(Data(#"{"draft":"","cardless":false}"#.utf8)))
        XCTAssertEqual(try TafsCloud.trialTry(Data(#"{"draft":null,"cardless":true}"#.utf8)).answer, .cardless(words: []))
        // A trial from before reads as one with a Card.
        let old = try KIFFClient.decoder.decode(TafsCloud.OpenTrial.self, from: Data(Self.openTrial.utf8))
        XCTAssertFalse(old.isCardless)
    }

    /// The Try sheet's read says this app can open a trial with no Card (`?can=cardless`); for such a version there is
    /// no Card to read in KIFF and nothing is an error: tafs cloud's lines are kept for the sheet.
    func testTryingAVersionWithNoCardKeepsTafsCloudsLines() async throws {
        let (model, id) = await kiffModel(signer: RecordingSigner())
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/try?can=cardless"] = (200, Self.cardlessTry)

        let draft = await model.trialCard(Self.v2, of: id)
        XCTAssertNil(draft)
        XCTAssertNil(model.trialErrors[id])
        XCTAssertEqual(model.cardlessTry(id, version: 2)?.first, "Version 2 runs with no Card of its own while you try it.")
        XCTAssertNil(model.cardlessTry(id, version: 3), "only for the version Try answered")
        XCTAssertEqual(StubProtocol.sent.first { $0.url?.path == "/v1/tafs/depl_1/versions/2/try" }?.url?.query, "can=cardless")
        XCTAssertTrue(StubProtocol.sent.filter { $0.url?.path.hasPrefix("/v1/me/agent-drafts") ?? false }.isEmpty, "no KIFF draft read")

        // Try names a Card later: the earlier lines are forgotten.
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/try?can=cardless"] = (200, #"{"draft":"d_02"}"#)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_02"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"draft","version":"v7"}"#)
        _ = await model.trialCard(Self.v2, of: id)
        XCTAssertNil(model.cardlessTry(id, version: 2))
    }

    /// Start trying with no Card: nothing to confirm in KIFF, so no Face ID; the trial opens with no draft, and tafs
    /// cloud works the case out again.
    func testStartingATrialWithNoCardAsksNoFaceIDAndSendsNoDraft() async throws {
        let signer = RecordingSigner()
        let (model, id) = await kiffModel(signer: signer)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/try?can=cardless"] = (200, Self.cardlessTry)
        StubProtocol.responses["PUT /v1/tafs/depl_1/trial"] = (200, #"{"trial":\#(Self.cardlessTrial)}"#)

        let chat = await model.startTrying(Self.v2, of: id, shownDraft: "")
        XCTAssertNotNil(chat, model.trialErrors[id] ?? "")
        XCTAssertTrue(signer.signed.isEmpty, "no Face ID")
        XCTAssertTrue(StubProtocol.sent.filter { $0.url?.path.hasPrefix("/v1/me/agent-drafts") ?? false }.isEmpty, "nothing in KIFF")
        let put = try XCTUnwrap(sent("PUT", "/v1/tafs/depl_1/trial").first)
        XCTAssertEqual(body(put)["n"] as? Int, 2)
        XCTAssertNil(body(put)["draft"], "no draft key at all")
        XCTAssertEqual(model.openTrials[id]?.isCardless, true)
    }

    /// A sheet that showed a Card never starts a trial with none: Try now saying no Card is read again.
    func testASheetThatShowedACardDoesntStartOneWithNone() async throws {
        let signer = RecordingSigner()
        let (model, id) = await kiffModel(signer: signer)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/try?can=cardless"] = (200, Self.cardlessTry)

        let chat = await model.startTrying(Self.v2, of: id, shownDraft: "v7")
        XCTAssertNil(chat)
        XCTAssertTrue(sent("PUT", "/v1/tafs/depl_1/trial").isEmpty)
        XCTAssertTrue(signer.signed.isEmpty)
        XCTAssertEqual(model.trialErrors[id], Words.Version.Trial.changed)
    }

    /// A sheet that showed no Card, and Try now names one: nothing signed, nothing opened; the sheet reads it again.
    func testASheetThatShowedNoCardDoesntSignACard() async throws {
        let signer = RecordingSigner()
        let (model, id) = await kiffModel(signer: signer)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/try?can=cardless"] = (200, #"{"draft":"d_02"}"#)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_02"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"draft","version":"v7"}"#)

        let chat = await model.startTrying(Self.v2, of: id, shownDraft: "")
        XCTAssertNil(chat)
        XCTAssertTrue(signer.signed.isEmpty)
        XCTAssertTrue(sent("PUT", "/v1/tafs/depl_1/trial").isEmpty)
        XCTAssertNil(model.cardlessTry(id, version: 2))
    }

    /// Install of a trial with no Card: no draft to confirm in KIFF; the approval key signs the POST itself
    /// (`kiff.request.v1`, sent as `KIFF-Device-Signature`), as `…/live` is for a version with no Card draft.
    func testInstallingATrialWithNoCardSignsItsPost() async throws {
        let signer = RecordingSigner()
        let (model, id) = await kiffModel(signer: signer, trial: Self.cardlessTrial)
        XCTAssertEqual(model.openTrials[id]?.isCardless, true)
        StubProtocol.responses["POST /v1/tafs/depl_1/trial/install"] = (200, #"{"live":2,"ended":\#(Self.ended.replacingOccurrences(of: "back", with: "installed"))}"#)

        let done = await model.installTrial(id)
        XCTAssertTrue(done, model.trialErrors[id] ?? "")
        XCTAssertEqual(signer.signed.count, 1, "\(signer.signed)")
        XCTAssertTrue(signer.signed.first?.hasPrefix(["kiff.request.v1", "t_01", "POST", "/v1/tafs/depl_1/trial/install", Self.emptyBodyHash, ""].joined(separator: "\n")) == true,
                      "\(signer.signed)")
        let install = try XCTUnwrap(sent("POST", "/v1/tafs/depl_1/trial/install").first)
        let header = install.value(forHTTPHeaderField: "KIFF-Device-Signature")
        XCTAssertTrue(header?.hasPrefix("t=") == true && header?.hasSuffix(",v1=signature") == true, header ?? "no signature")
        XCTAssertTrue(StubProtocol.sent.filter { $0.url?.path.hasPrefix("/v1/me/agent-drafts") ?? false }.isEmpty, "nothing in KIFF")
        XCTAssertNil(model.openTrials[id])
    }

    /// Install backed out of at Face ID: nothing is sent, and the trial stays open.
    func testInstallingATrialWithNoCardBackedOutSendsNothing() async throws {
        let signer = FaceIDSigner()
        signer.refuse = true
        let (model, id) = await kiffModel(signer: signer, trial: Self.cardlessTrial)
        let done = await model.installTrial(id)
        XCTAssertFalse(done)
        XCTAssertTrue(sent("POST", "/v1/tafs/depl_1/trial/install").isEmpty)
        XCTAssertNotNil(model.openTrials[id])
        XCTAssertNil(model.trialErrors[id], "backing out isn't an error")
    }

    /// Go back from a trial with no Card: nothing in KIFF to end, so only tafs cloud is told.
    func testGoingBackFromATrialWithNoCardEndsNothingInKIFF() async throws {
        let signer = RecordingSigner()
        let (model, id) = await kiffModel(signer: signer, trial: Self.cardlessTrial)
        StubProtocol.responses["DELETE /v1/tafs/depl_1/trial"] = (200, #"{"ended":\#(Self.ended)}"#)

        let done = await model.goBackFromTrial(id)
        XCTAssertTrue(done, model.trialErrors[id] ?? "")
        XCTAssertTrue(signer.signed.isEmpty)
        XCTAssertTrue(StubProtocol.sent.filter { $0.url?.path.hasPrefix("/v1/me/agent-drafts") ?? false }.isEmpty, "nothing in KIFF")
        XCTAssertEqual(sent("DELETE", "/v1/tafs/depl_1/trial").count, 1)
        XCTAssertNil(model.openTrials[id])
    }

    /// Versions keeps one line about each ended trial.
    func testAnEndedTrialIsOneLine() throws {
        let t = try KIFFClient.decoder.decode(TafsCloud.TrialSummary.self, from: Data(Self.ended.utf8))
        XCTAssertTrue(VersionsPanel.tried(t).hasPrefix("Tried "))
        XCTAssertTrue(VersionsPanel.tried(t).hasSuffix(" · 3 calls, 1 held · went back"))
    }
}
