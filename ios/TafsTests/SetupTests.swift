import CryptoKit
import XCTest
@testable import Tafs

/// The setup chat (kiff/tafs#50, contract 1 on kiff/agents#91): starting Setup once, its
/// thread of messages and components, and the owner's answers.
@MainActor
final class SetupTests: XCTestCase {
    /// A plan step's mark reads its words to VoiceOver, never tafs cloud's raw status ("done").
    func testAStepsMarkReadsTheWordsNotTheStatus() throws {
        XCTAssertEqual(StepMark.words("done"), Words.Coach.Plan.stepDone)
        XCTAssertEqual(StepMark.words("failed"), Words.Coach.Plan.stepFailed)
        XCTAssertEqual(StepMark.words("active"), Words.Coach.Plan.stepActive)
        XCTAssertEqual(StepMark.words("skipped"), Words.Coach.Plan.stepSkipped)
        XCTAssertEqual(StepMark.words("pending"), Words.Coach.Plan.stepPending)
        XCTAssertEqual(StepMark.words("something new"), Words.Coach.Plan.stepPending, "a status this app doesn't know reads as to do")
        XCTAssertEqual(Words.Coach.Plan.stepDone, "Done")
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let file = try String(contentsOf: views.appendingPathComponent("SetupChatView.swift"), encoding: .utf8)
        XCTAssertTrue(file.contains(".accessibilityLabel(Self.words(status))"))
        XCTAssertFalse(file.contains(".accessibilityLabel(status)"))
    }

    func testAConversationReadCannotOverwriteANewCoachConversation() async throws {
        let model = await model(signer: FaceIDSigner())
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        await model.loadSetup()
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[{"at":"2026-11-01T12:00:00Z","from":"taf","text":"Earlier taf's answer","session":"previous"}],"components":[]}"#)
        StubProtocol.holdOnce = "GET /v1/tafs/taf-setup/conversation"
        let old = Task { await model.loadSetupThread() }
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
            DispatchQueue.global().async { StubProtocol.arrived.wait(); done.resume() }
        }
        model.newSetupChat()
        StubProtocol.release.signal()
        await old.value
        XCTAssertTrue(model.setupThread.messages.isEmpty)
        XCTAssertTrue(model.setupFresh)
    }
    /// A new Coach conversation opens to tafs cloud's recipes, by category in its order (kiff/tafs#476):
    /// a category with none isn't shown, and a tap fills the message box and sends nothing.
    func testCoachOpensToTafsCloudsRecipesAndATapOnlyFillsTheBox() async throws {
        let model = await model(signer: FaceIDSigner())
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/recipes"] = (200, #"{"categories":[{"id":"money","title":"Money"},{"id":"errands","title":"Errands"},{"id":"customers","title":"Customers"}],"recipes":[{"id":"refunds","title":"Refunds within a limit","category":"money","line":"Refunds what fits the Card.","say":"Refund customers up to 40 EUR."},{"id":"orders","title":"Answer questions about orders","category":"customers","line":"Answers from the orders.","say":"Answer order questions."}],"filtered":true}"#)
        await model.loadSetup()
        let groups = try XCTUnwrap(model.recipes).byCategory
        XCTAssertEqual(groups.map(\.category.title), ["Money", "Customers"])
        XCTAssertEqual(groups.map { $0.recipes.map(\.id) }, [["refunds"], ["orders"]])
        StubProtocol.sent = []
        model.fillRecipe(groups[0].recipes[0])
        XCTAssertEqual(model.setupDraft, "Refund customers up to 40 EUR.")
        XCTAssertTrue(StubProtocol.sent.isEmpty)
        // Another account's session never shows this account's recipes.
        StubProtocol.responses["GET /v1/recipes"] = (503, #"{"error":"down"}"#)
        await model.useSession("kiff_dev_y", tenant: "t_02")
        XCTAssertNil(model.recipes)
    }

    /// Recipes tafs cloud couldn't give leave Coach usable: no recipes, the conversation as before.
    func testRecipesNotReadLeaveCoachUsable() async throws {
        let model = await model(signer: FaceIDSigner())
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/recipes"] = (503, #"{"error":"down"}"#)
        await model.loadSetup()
        XCTAssertNil(model.recipes)
        XCTAssertEqual(model.setupTaf?.id, "taf-setup")
    }

    /// No recipes come while tafs cloud doesn't show them (a live taf, or suggestions off), and
    /// none are drawn.
    func testNoRecipesComeWhenTafsCloudDoesntShowThemAndNoneAreDrawn() async throws {
        let model = await model(signer: FaceIDSigner())
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/recipes"] = (200, #"{"categories":[{"id":"money","title":"Money"}],"recipes":[],"filtered":true,"shown":false,"suggestions":{"show":true,"words":"The account has a live taf, so a new conversation with Coach opens blank."}}"#)
        await model.loadSetup()
        let read = try XCTUnwrap(model.recipes)
        XCTAssertFalse(read.shown)
        XCTAssertTrue(read.byCategory.isEmpty)
    }

    /// The account's "Show suggestions" setting is read and changed in tafs cloud, and the
    /// recipes are read again after a change.
    func testTheSuggestionsSettingIsReadAndChangedInTafsCloudAndTheRecipesReadAgain() async throws {
        let model = await model(signer: FaceIDSigner())
        StubProtocol.responses["GET /v1/me/suggestions"] = (200, #"{"suggestions":{"show":true,"words":"Suggestions show in a new conversation with Coach until the account's first taf is live."}}"#)
        await model.loadSuggestions()
        XCTAssertEqual(model.suggestions?.show, true)
        StubProtocol.responses["PUT /v1/me/suggestions"] = (200, #"{"suggestions":{"show":false,"words":"Suggestions are off for this account."}}"#)
        StubProtocol.responses["GET /v1/recipes"] = (200, #"{"categories":[],"recipes":[],"shown":false,"suggestions":{"show":false,"words":"Suggestions are off for this account."}}"#)
        StubProtocol.sent = []
        await model.setSuggestions(false)
        let put = try XCTUnwrap(StubProtocol.sent.first { $0.httpMethod == "PUT" && $0.url?.path == "/v1/me/suggestions" })
        XCTAssertEqual(String(data: try XCTUnwrap(put.httpBody), encoding: .utf8), #"{"show":false}"#)
        XCTAssertEqual(model.suggestions, TafsCloud.Suggestions(show: false, words: "Suggestions are off for this account."))
        XCTAssertEqual(model.recipes?.shown, false)
        XCTAssertFalse(model.suggestionsBusy)
        XCTAssertNil(model.suggestionsError)
    }

    /// A viewer's change is refused: the setting stays as it was, and the refusal is said in
    /// tafs cloud's words.
    func testARefusedSuggestionsChangeIsSaidInTafsCloudsWordsAndNothingChanges() async throws {
        let model = await model(signer: FaceIDSigner())
        StubProtocol.responses["GET /v1/me/suggestions"] = (200, #"{"suggestions":{"show":true,"words":"On"}}"#)
        await model.loadSuggestions()
        StubProtocol.responses["PUT /v1/me/suggestions"] = (403, #"{"error":"the suggestions setting is for the people who manage the account's tafs"}"#)
        await model.setSuggestions(false)
        XCTAssertEqual(model.suggestions?.show, true)
        XCTAssertEqual(model.suggestionsError, "It didn't change. the suggestions setting is for the people who manage the account's tafs")
        XCTAssertFalse(model.suggestionsBusy)
    }

    static let setupJSON = #"{"id":"taf-setup","name":"Setup","job":"setup","kiff_agent":"setup","status":"active","next_run":null,"last_run":null}"#

    private func model(signer: FaceIDSigner, vendor: StubVendor = StubVendor(), remembered: UserDefaults? = nil) async -> AppModel {
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        Keychain.delete(AppModel.planqueAccount)
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let kiff = KIFFClient(baseURL: URL(string: "https://api.test")!, gatewayURL: URL(string: "https://mcp.test")!, token: "kiff_dev_x", session: session)
        let cloud = TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: session)
        let planque = PlanqueClient(baseURL: URL(string: "https://planque.test")!, session: session)
        let model = AppModel(signer: signer, kiff: kiff, cloud: cloud, planque: planque, vendorSignIn: vendor, remembered: remembered)
        // Ready whatever runs the tests: a Mac with no Touch ID isn't, and the signer here is a stub.
        model.readApprovalReadiness = { .ready }; model.checkApprovalReadiness()
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":null}"#)
        StubProtocol.responses["GET /v1/me/devices"] = (200, #"{"devices":[{"id":"dev_phone01","this_device":true}]}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[]}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[]}"#)
        // KIFF's own preview of Coach's first start, worded for its one Card, as `startJSON` draws it (shown = signed).
        StubProtocol.responses["POST /v1/me/agent-drafts/preview"] = (200, Self.startPreview)
        StubProtocol.responses["POST /v1/connections/batch/preview"] = (200, Self.startPreview)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        return model
    }

    private func body(_ request: URLRequest?) -> [String: Any] {
        guard let data = request?.httpBody, let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return [:] }
        return json
    }

    private func sent(_ method: String, _ host: String, _ path: String) -> [URLRequest] {
        StubProtocol.sent.filter { $0.httpMethod == method && $0.url?.host == host && $0.url?.path == path }
    }

    /// One Face ID starts it all, once: planque gets the phone's key and, as it needs one (`needs_key`), a
    /// connector key, and Setup starts from a no-tools draft whose key tafs cloud claims.
    func testStartSetupOnce() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        StubProtocol.responses["POST /v1/keys"] = (201, #"{"id":"key_c","plaintext":"kiff_live_connector","roles":["connector"]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = (409, #"{"error":"no connector key stands for this account","code":"needs_key"}"#)
        StubProtocol.thenRespond["POST /v1/accounts/t_01/enrolment"] = ["POST /v1/accounts/t_01/enrolment": (201, #"{"tenant":"t_01","device":"ab12"}"#)]
        StubProtocol.responses["POST /v1/me/agent-drafts"] = (201, #"{"id":"drf_s","agent_id":"setup","status":"confirmed","version":"v1","claim_secret":"kiff_claim_x","no_tools":true,"cards":[]}"#)
        StubProtocol.responses["POST /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)

        let started = await model.startSetup()
        XCTAssertTrue(started, model.setupError ?? "")
        XCTAssertEqual(signer.prompts, ["tafs.setup.v1|t_01"])
        XCTAssertTrue(model.planqueReady)
        XCTAssertEqual(model.setupTaf?.id, "taf-setup")
        let draft = try XCTUnwrap(sent("POST", "api.test", "/v1/me/agent-drafts").first)
        XCTAssertEqual(body(draft)["no_tools"] as? Bool, true)
        XCTAssertEqual(body(draft)["agent_id"] as? String, "setup")
        XCTAssertNil(body(draft)["cards"], "a no-tools draft sends no Cards")
        XCTAssertNotNil(draft.value(forHTTPHeaderField: "KIFF-Device-Signature"))
        XCTAssertNotNil(sent("POST", "api.test", "/v1/keys").first?.value(forHTTPHeaderField: "KIFF-Device-Signature"))
        let start = try XCTUnwrap(sent("POST", "cloud.test", "/v1/setup").first)
        XCTAssertEqual(body(start) as? [String: String], ["draft_id": "drf_s", "claim_secret": "kiff_claim_x"])
        XCTAssertNil(model.kiff.setupSigner)
        XCTAssertNil(model.planque.signer)

        StubProtocol.sent = []
        let again = await model.startSetup()
        XCTAssertTrue(again)
        XCTAssertEqual(signer.prompts.count, 1, "no second Face ID")
        XCTAssertTrue(StubProtocol.sent.isEmpty)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// KIFF's answer to this phone's preview of `startJSON`'s draft: its one Card, `c1`, worded; no digests, as the draft has none.
    private static let startPreview = #"{"agent_id":"setup","cards":[{"id":"c1","lines":["See your tafs, up to 500 a day"]}]}"#

    private static func startJSON(pair: Bool = true, draftPath: String = "/v1/me/agent-drafts") -> String {
        let connect = #"{"id":"connect","method":"POST","path":"/v1/connections/batch","gateway":true,"body":{"connections":[{"name":"tafs_state"}]},"lines":["See your tafs"]}"#
        let draft = #"{"id":"draft","method":"POST","path":"\#(draftPath)","body":{"agent_id":"setup","label":"Coach","cards":[{"id":"c1","subject":"setup","title":"Coach's reads"}]},"card_title":"Coach's Cards","cards":[{"title":"Reads","lines":["See your tafs, up to 500 a day"]}]}"#
        let step = #"{"title":"Coach's tools","intro":"What Coach may do","groups":[],"details":"","ask":"Give Coach these tools?","give":"Start Coach","not_now":"Not now","row":"Coach's tools"}"#
        return #"{"setup":null,"tools":null,"start":{"state":"to_give","scheme":"\#(pair ? "kiff.requests.v1" : "kiff.request.v1")","agent_id":"setup","requests":[\#(pair ? connect + "," : "")\#(draft)],"coach_tools_step":\#(step)}}"#
    }

    /// A first start whose Card opens a category with no KIFF lines drawn for it isn't offered: Start would take the
    /// Face ID for a start that can't happen. With KIFF's lines drawn, it is, the pair and the draft alone alike.
    func testAFirstStartWhoseCardOpensWithoutKIFFsLinesIsNotStartable() throws {
        let plain = #"{"id":"c1","subject":"setup","title":"Coach's reads"}"#
        let opens = #"{"title":"Coach's desk","grants":[{"action":"door_send_d1","opens":[{"class":"irreversible"}]}]}"#
        let lines = #"["See your tafs, up to 500 a day"]"#
        for pair in [true, false] {
            let worded = Self.startJSON(pair: pair).replacingOccurrences(of: plain, with: opens)
            XCTAssertNotEqual(worded, Self.startJSON(pair: pair))
            XCTAssertTrue(try XCTUnwrap(TafsCloud.CoachStart.read(Data(worded.utf8))).startable, "drawn in KIFF's lines")
            let unworded = worded.replacingOccurrences(of: lines, with: "[]")
            XCTAssertNotEqual(unworded, worded)
            let start = try XCTUnwrap(TafsCloud.CoachStart.read(Data(unworded.utf8)))
            XCTAssertFalse(start.startable, "an opening with no lines drawn: Start isn't offered")
            XCTAssertFalse(start.oneScreen)
        }
    }

    /// tafs cloud's first start reads as sent: the two requests with their bodies' own bytes, the
    /// step's words, and whether the phone may sign it. Anything but the routes it names is no start.
    func testCoachsFirstStartReadsAsTafsCloudSendsIt() throws {
        let pair = try XCTUnwrap(TafsCloud.CoachStart.read(Data(Self.startJSON().utf8)))
        XCTAssertTrue(pair.startable)
        XCTAssertTrue(pair.together)
        XCTAssertEqual(pair.connect?.gateway, true)
        XCTAssertEqual(String(decoding: try XCTUnwrap(pair.draft?.body), as: UTF8.self), #"{"agent_id":"setup","label":"Coach","cards":[{"id":"c1","subject":"setup","title":"Coach's reads"}]}"#, "the body's own bytes")
        XCTAssertEqual(pair.tools.connect?.lines, ["See your tafs"])
        XCTAssertEqual(pair.tools.step?.give, "Start Coach")
        // KIFF's words for the Cards are drawn beside the draft that's signed, never in its place.
        XCTAssertEqual(pair.tools.card?.cardTitle, "Coach's Cards")
        XCTAssertEqual(pair.tools.card?.cards.first?.lines, ["See your tafs, up to 500 a day"])
        XCTAssertEqual(pair.tools.card?.body, pair.draft?.body)
        XCTAssertTrue(pair.tools.toGive)
        let alone = try XCTUnwrap(TafsCloud.CoachStart.read(Data(Self.startJSON(pair: false).utf8)))
        XCTAssertTrue(alone.startable)
        XCTAssertFalse(alone.together)
        XCTAssertFalse(try XCTUnwrap(TafsCloud.CoachStart.read(Data(Self.startJSON(draftPath: "/v1/me/agents").utf8))).startable,
                       "a request to another route is never signed")
        XCTAssertNil(TafsCloud.CoachStart.read(Data(#"{"setup":null,"tools":null}"#.utf8)), "a tafs cloud from before it")
        // Never Cards the person hasn't read in KIFF's own words: a draft without them is no start.
        let unworded = Self.startJSON().replacingOccurrences(of: #","card_title":"Coach's Cards","cards":[{"title":"Reads","lines":["See your tafs, up to 500 a day"]}]"#, with: "")
        XCTAssertNotEqual(unworded, Self.startJSON())
        XCTAssertFalse(try XCTUnwrap(TafsCloud.CoachStart.read(Data(unworded.utf8))).startable)
    }

    /// Start opens what Coach is given, and its one button starts Coach and gives its tools under
    /// one Face ID: the batch and Coach's draft are signed once, together, by the approval key, the
    /// batch goes first and the draft after it, each as tafs cloud wrote it, then tafs cloud claims
    /// the draft's key. No second step asks for the tools.
    func testCoachsFirstStartGivesItsToolsUnderOneFaceID() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        StubProtocol.responses["GET /v1/setup"] = (200, Self.startJSON())
        await model.loadSetup()
        XCTAssertEqual(model.coachStart?.startable, true)
        XCTAssertEqual(model.coachTools?.toGive, true, "drawn as the tools step")
        StubProtocol.responses["POST /v1/keys"] = (201, #"{"id":"key_c","plaintext":"kiff_live_connector","roles":["connector"]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = (201, #"{"tenant":"t_01","device":"ab12","kept":true}"#)
        StubProtocol.responses["POST /v1/connections/batch"] = (200, "{}")
        StubProtocol.responses["POST /v1/me/agent-drafts"] = (201, #"{"id":"drf_s","agent_id":"setup","status":"confirmed","version":"v1","claim_secret":"kiff_claim_x","cards":[]}"#)
        StubProtocol.responses["POST /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.sent = []

        let given = await model.giveCoachTools()
        XCTAssertTrue(given, model.coachToolsError ?? "")
        XCTAssertEqual(signer.prompts, ["tafs.setup.v1|t_01"], "one Face ID")
        XCTAssertEqual(model.setupTaf?.id, "taf-setup")
        XCTAssertNil(model.coachStart)

        let batch = try XCTUnwrap(sent("POST", "mcp.test", "/v1/connections/batch").first)
        let draft = try XCTUnwrap(sent("POST", "api.test", "/v1/me/agent-drafts").first)
        XCTAssertEqual(String(decoding: try XCTUnwrap(batch.httpBody), as: UTF8.self), #"{"connections":[{"name":"tafs_state"}]}"#)
        XCTAssertEqual(String(decoding: try XCTUnwrap(draft.httpBody), as: UTF8.self), #"{"agent_id":"setup","cards":[{"id":"c1","subject":"setup","title":"Coach's reads"}],"label":"Coach"}"#,
                       "the draft's own canonical bytes, the ones the shown = signed check holds")
        let order = StubProtocol.sent.compactMap { r -> String? in
            guard let p = r.url?.path, r.httpMethod == "POST", ["/v1/connections/batch", "/v1/me/agent-drafts", "/v1/setup"].contains(p) else { return nil }
            return p
        }
        XCTAssertEqual(order, ["/v1/connections/batch", "/v1/me/agent-drafts", "/v1/setup"], "the batch, then the draft, then the claim")
        let one = try XCTUnwrap(batch.value(forHTTPHeaderField: "KIFF-Device-Signature"))
        let other = try XCTUnwrap(draft.value(forHTTPHeaderField: "KIFF-Device-Signature"))
        XCTAssertTrue(one.contains(",v3=signature,with=sha256:") && other.contains(",v3=signature,with=sha256:"), "\(one) \(other)")
        XCTAssertEqual(one.prefix(while: { $0 != "," }), other.prefix(while: { $0 != "," }), "one signed_at")
        XCTAssertNotEqual(one, other, "each names the other's hash")
        let together = try XCTUnwrap(signer.quiet.first { $0.hasPrefix("kiff.requests.v1\nt_01\n") }, "\(signer.quiet)")
        XCTAssertEqual(together.split(separator: "\n").count, 5, "the scheme, the account, the time, two hashes")
        XCTAssertEqual(body(sent("POST", "cloud.test", "/v1/setup").first) as? [String: String], ["draft_id": "drf_s", "claim_secret": "kiff_claim_x"])
        XCTAssertTrue(sent("POST", "api.test", "/v1/me/agent-drafts").count == 1, "no empty draft first")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// `startJSON`'s batch, and the same as a computer may ask for it: the control server's tools, each `control: true`.
    private static let ownBatch = #"{"connections":[{"name":"tafs_state"}]}"#
    private static let controlBatch = #"{"connections":[{"name":"tafs_state","control":true}]}"#

    /// tafs cloud's list of asks for this phone: one computer's ask for Coach's tools step, with `body`'s bytes and their hash.
    private static func batchAsk(_ body: String) -> String {
        let sha = SHA256.hash(data: Data(body.utf8)).map { String(format: "%02x", $0) }.joined()
        let quoted = body.replacingOccurrences(of: "\"", with: "\\\"")
        return #"{"asks":[{"id":"ask_1","status":"open","computer":"dev_mac","computer_name":"Studio Mac","method":"POST","url":"https://mcp.test/v1/connections/batch","body":"\#(quoted)","body_sha256":"\#(sha)","expires_at":"2026-12-15T15:00:00Z"}]}"#
    }

    /// A computer's ask for Coach's tools step (3.1, as Android's): drawn with KIFF's own lines for this phone's own first
    /// start, and approved through that same start under one Face ID: the asked batch's own bytes, naming the ask, then the
    /// draft, then tafs cloud's claim. Fails when the asked batch isn't held to this phone's own (plant: the equality in
    /// `coachToolsAskFrame` dropped), or the ask isn't named (plant: no `ask` on `connectBatch`).
    func testAComputersAskForCoachsToolsIsDrawnFromThisPhonesStartAndAnsweredThroughIt() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        StubProtocol.responses["GET /v1/setup"] = (200, Self.startJSON().replacingOccurrences(of: Self.ownBatch, with: Self.controlBatch))
        // The computer wrote the same batch with its keys in another order: the same JSON, its own bytes.
        let asked = #"{"connections":[{"control":true,"name":"tafs_state"}]}"#
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, Self.batchAsk(asked))
        await model.loadAsks()
        let ask = try XCTUnwrap(model.asks.first)
        XCTAssertEqual(model.askAct(ask), .coachTools)
        XCTAssertEqual(model.askFrames[ask.id], .lines(["See your tafs, up to 500 a day"]), "KIFF's own lines for this phone's start")
        XCTAssertTrue(signer.prompts.isEmpty, "drawn with no Face ID")
        StubProtocol.responses["POST /v1/connections/batch"] = (200, "{}")
        StubProtocol.responses["POST /v1/me/agent-drafts"] = (201, #"{"id":"drf_s","agent_id":"setup","status":"confirmed","version":"v1","claim_secret":"kiff_claim_x","cards":[]}"#)
        StubProtocol.responses["POST /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.sent = []

        let approved = await model.approveAsk(ask, reason: "Start Coach")
        XCTAssertTrue(approved, model.askError ?? "")
        XCTAssertEqual(signer.prompts, ["tafs.ask.v1|t_01|ask_1"], "one Face ID, naming the ask")
        XCTAssertEqual(model.setupTaf?.id, "taf-setup")
        let batch = try XCTUnwrap(sent("POST", "mcp.test", "/v1/connections/batch").first)
        XCTAssertEqual(String(decoding: try XCTUnwrap(batch.httpBody), as: UTF8.self), asked, "the asked bytes, so KIFF closes the ask")
        XCTAssertEqual(batch.value(forHTTPHeaderField: Asks.header), "ask_1")
        let draft = try XCTUnwrap(sent("POST", "api.test", "/v1/me/agent-drafts").first)
        XCTAssertNil(draft.value(forHTTPHeaderField: Asks.header), "the draft carries no ask")
        let one = try XCTUnwrap(batch.value(forHTTPHeaderField: "KIFF-Device-Signature"))
        let other = try XCTUnwrap(draft.value(forHTTPHeaderField: "KIFF-Device-Signature"))
        XCTAssertEqual(one.prefix(while: { $0 != "," }), other.prefix(while: { $0 != "," }), "one signed_at: signed together")
        let order = StubProtocol.sent.compactMap { r -> String? in
            guard let p = r.url?.path, r.httpMethod == "POST", ["/v1/connections/batch", "/v1/me/agent-drafts", "/v1/setup"].contains(p) else { return nil }
            return p
        }
        XCTAssertEqual(order, ["/v1/connections/batch", "/v1/me/agent-drafts", "/v1/setup"], "the batch, then the draft, then the claim")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// The start is read again at the tap: one whose draft KIFF now words otherwise draws a new frame, and nothing the person
    /// didn't see is signed or sent. Fails when the re-check at the tap is dropped (plant: `now == drawn` in
    /// `approveCoachToolsAsk`).
    func testAComputersAskWhoseStartChangedAfterItWasDrawnIsDrawnAgainNotSigned() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        StubProtocol.responses["GET /v1/setup"] = (200, Self.startJSON().replacingOccurrences(of: Self.ownBatch, with: Self.controlBatch))
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, Self.batchAsk(Self.controlBatch))
        await model.loadAsks()
        let ask = try XCTUnwrap(model.asks.first)
        XCTAssertEqual(model.askFrames[ask.id], .lines(["See your tafs, up to 500 a day"]))
        // KIFF now words the draft otherwise: the person hasn't seen these lines.
        let reworded = #"{"agent_id":"setup","cards":[{"id":"c1","lines":["See your tafs, up to 900 a day"]}]}"#
        StubProtocol.responses["POST /v1/me/agent-drafts/preview"] = (200, reworded)
        StubProtocol.responses["POST /v1/connections/batch/preview"] = (200, reworded)
        StubProtocol.sent = []
        let approved = await model.approveAsk(ask, reason: "Start Coach")
        XCTAssertFalse(approved)
        XCTAssertTrue(signer.prompts.isEmpty, "no Face ID for lines not seen")
        XCTAssertTrue(sent("POST", "mcp.test", "/v1/connections/batch").isEmpty)
        XCTAssertEqual(model.askFrames[ask.id], .lines(["See your tafs, up to 900 a day"]), "drawn again, to read and approve")
        XCTAssertEqual(model.askError, Words.Version.outOfDateCard)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A computer's ask for Coach's tools once Coach exists (3.1, as Android's): drawn with the step's Cards in KIFF's words,
    /// and given through this phone's own Give, behind its one Face ID, with the asked batch's own bytes naming the ask; the
    /// draft carries none, and nothing is claimed. Fails when Give sends tafs cloud's batch, not the asked bytes (plant:
    /// `asked.map` dropped in `giveCoachTools`).
    func testAComputersAskForCoachsToolsAfterCoachExistsIsGivenThroughThisPhonesGive() async throws {
        let batch = #"{"connections":[{"name":"taf_task","control":true}]}"#
        let connect = #"{"id":"connect","method":"POST","path":"/v1/connections/batch","gateway":true,"body":\#(batch),"lines":["Hand tasks to your tafs"]}"#
        let draft = #"{"id":"draft","method":"POST","path":"/v1/me/agent-drafts","body":{"agent_id":"setup","label":"Coach","cards":[{"title":"Coach's tasks"}]},"card_title":"Coach's Card","cards":[{"title":"Tasks","lines":["Hand a task to a taf, up to 50 a day"]}]}"#
        let tools = #"{"state":"to_give","scheme":"kiff.requests.v1","requests":[\#(connect),\#(draft)],"connect":{"body":\#(batch),"lines":["Hand tasks to your tafs"]}}"#
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON),"tools":\#(tools)}"#)
        await model.loadSetup()
        XCTAssertNotNil(model.setupTaf)
        // The computer wrote the same batch with its keys in another order.
        let asked = #"{"connections":[{"control":true,"name":"taf_task"}]}"#
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, Self.batchAsk(asked))
        await model.loadAsks()
        let ask = try XCTUnwrap(model.asks.first)
        XCTAssertEqual(model.askFrames[ask.id], .lines(["Hand a task to a taf, up to 50 a day"]), "the step's Cards in KIFF's words")
        // Another batch than the step's is never drawn: Decline only (plant: the JCS equality in `coachToolsAskFrameAfter`).
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, Self.batchAsk(#"{"connections":[{"name":"taf_task","control":true},{"name":"taf_more","control":true}]}"#))
        await model.loadAsks()
        XCTAssertNil(model.askFrames["ask_1"], "another batch has no frame")
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, Self.batchAsk(asked))
        await model.loadAsks()
        StubProtocol.responses["POST /v1/connections/batch"] = (200, "{}")
        StubProtocol.responses["POST /v1/me/agent-drafts"] = (201, #"{"id":"drf_t","agent_id":"setup","status":"confirmed","version":"v2","cards":[]}"#)
        StubProtocol.thenRespond["POST /v1/me/agent-drafts"] = ["GET /v1/setup": (200, #"{"setup":\#(Self.setupJSON),"tools":{"state":"given"}}"#)]
        StubProtocol.sent = []
        let approved = await model.approveAsk(ask, reason: "Give Coach its tools")
        XCTAssertTrue(approved, model.askError ?? "")
        XCTAssertEqual(signer.prompts, ["tafs.coach-tools.v1|t_01"], "one Face ID, the Give's own")
        let sentBatch = try XCTUnwrap(sent("POST", "mcp.test", "/v1/connections/batch").first)
        XCTAssertEqual(String(decoding: try XCTUnwrap(sentBatch.httpBody), as: UTF8.self), asked, "the asked bytes, so KIFF closes the ask")
        XCTAssertEqual(sentBatch.value(forHTTPHeaderField: Asks.header), "ask_1")
        XCTAssertNil(try XCTUnwrap(sent("POST", "api.test", "/v1/me/agent-drafts").first).value(forHTTPHeaderField: Asks.header))
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/setup").isEmpty, "Coach exists: nothing claimed")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// An asked batch that isn't this phone's own start's is never drawn or sent, and neither is one on an account that already
    /// has Coach (a lone batch: Decline only until KIFF words a batch alone). Nothing asks for Face ID.
    func testAComputersAskForAnotherBatchIsNeverDrawnOrSent() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        StubProtocol.responses["GET /v1/setup"] = (200, Self.startJSON().replacingOccurrences(of: Self.ownBatch, with: Self.controlBatch))
        let other = #"{"connections":[{"name":"tafs_state","control":true},{"name":"tafs_tafs","control":true}]}"#
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, Self.batchAsk(other))
        await model.loadAsks()
        let ask = try XCTUnwrap(model.asks.first)
        XCTAssertEqual(model.askAct(ask), .coachTools)
        XCTAssertNil(model.askFrames[ask.id])
        StubProtocol.sent = []
        let approved = await model.approveAsk(ask, reason: "Start Coach")
        XCTAssertFalse(approved)
        XCTAssertTrue(signer.prompts.isEmpty)
        XCTAssertTrue(sent("POST", "mcp.test", "/v1/connections/batch").isEmpty)

        // The account has Coach: its own batch is a lone batch now, with no draft to word it.
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, Self.batchAsk(Self.controlBatch))
        await model.loadSetup()
        await model.loadAsks()
        XCTAssertNil(model.askFrames["ask_1"])
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Words handed over and Send, before Coach exists: with tafs cloud's first start, Send opens
    /// the step that shows what Coach is given and sends nothing; the words stay in the composer.
    func testSendOpensTheStepBeforeCoachStarts() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        StubProtocol.responses["GET /v1/setup"] = (200, Self.startJSON())
        await model.loadSetup()
        StubProtocol.sent = []
        let taken = await model.submitSetup("Chase my overdue invoices")
        XCTAssertFalse(taken, "the words stay in the composer")
        XCTAssertTrue(model.coachToolsAsked, "the step opens")
        XCTAssertTrue(signer.prompts.isEmpty, "no Face ID yet")
        XCTAssertTrue(StubProtocol.sent.allSatisfy { $0.httpMethod == "GET" }, "nothing sent")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// With Start's own words (`start.words`), Start's screen draws them and what's signed, so
    /// Send signs and starts Coach under the one Face ID, then goes on to send: no step opens.
    /// Without a line or a button, it's the step as before.
    /// The Card step on a phone with no Face ID or Touch ID: the approval key needs one, never the passcode, so Give asks for
    /// nothing and sends nothing, and says what to do in the readiness's own words.
    func testAPhoneThatCantApproveSignsNothingAtTheCardStep() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        StubProtocol.responses["GET /v1/setup"] = (200, Self.startJSON())
        await model.loadSetup()
        XCTAssertEqual(model.coachStart?.startable, true)
        model.readApprovalReadiness = { .noneEnrolled }
        model.checkApprovalReadiness()
        XCTAssertTrue(model.approvalBlocked)
        StubProtocol.sent = []
        let given = await model.giveCoachTools()
        XCTAssertFalse(given)
        XCTAssertEqual(signer.prompts, [], "no prompt")
        XCTAssertTrue(sent("POST", "mcp.test", "/v1/connections/batch").isEmpty, "nothing sent")
        XCTAssertTrue(sent("POST", "api.test", "/v1/me/agent-drafts").isEmpty)
        XCTAssertEqual(model.coachToolsError, ApprovalReadiness.noneEnrolled.short(kind: Biometry.kind))
        model.readApprovalReadiness = { .ready }
        model.checkApprovalReadiness()
    }

    func testStartsOwnWordsMakeOneScreenAndSendSignsAndSends() async throws {
        let worded = Self.startJSON().replacingOccurrences(of: #""coach_tools_step":"#,
            with: #""words":{"lead":"Start sets up approvals and gives Coach its tools.","start":"Start","does":"One fingerprint, on this device."},"coach_tools_step":"#)
        let read = try XCTUnwrap(TafsCloud.CoachStart.read(Data(worded.utf8)))
        XCTAssertEqual(read.words, TafsCloud.CoachStart.Words(lead: "Start sets up approvals and gives Coach its tools.", start: "Start", does: "One fingerprint, on this device."))
        XCTAssertTrue(read.oneScreen)
        XCTAssertFalse(try XCTUnwrap(TafsCloud.CoachStart.read(Data(Self.startJSON().utf8))).oneScreen, "a tafs cloud from before them")
        let noButton = worded.replacingOccurrences(of: #""start":"Start","#, with: #""start":" ","#)
        XCTAssertNil(try XCTUnwrap(TafsCloud.CoachStart.read(Data(noButton.utf8))).words, "no button, no screen of its own")
        let unworded = worded.replacingOccurrences(of: #","card_title":"Coach's Cards","cards":[{"title":"Reads","lines":["See your tafs, up to 500 a day"]}]"#, with: "")
        XCTAssertFalse(try XCTUnwrap(TafsCloud.CoachStart.read(Data(unworded.utf8))).oneScreen, "never Cards unread")

        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        StubProtocol.responses["GET /v1/setup"] = (200, worded)
        await model.loadSetup()
        XCTAssertEqual(model.coachStart?.oneScreen, true)
        StubProtocol.responses["POST /v1/keys"] = (201, #"{"id":"key_c","plaintext":"kiff_live_connector","roles":["connector"]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = (201, #"{"tenant":"t_01","device":"ab12","kept":true}"#)
        StubProtocol.responses["POST /v1/connections/batch"] = (200, "{}")
        StubProtocol.responses["POST /v1/me/agent-drafts"] = (201, #"{"id":"drf_s","agent_id":"setup","status":"confirmed","version":"v1","claim_secret":"kiff_claim_x","cards":[]}"#)
        StubProtocol.responses["POST /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.sent = []
        _ = await model.submitSetup("Chase my overdue invoices")
        XCTAssertFalse(model.coachToolsAsked, "no step opens")
        XCTAssertEqual(signer.prompts, ["tafs.setup.v1|t_01"], "one Face ID")
        XCTAssertEqual(model.setupTaf?.id, "taf-setup")
        XCTAssertEqual(sent("POST", "mcp.test", "/v1/connections/batch").count, 1)
        XCTAssertEqual(sent("POST", "api.test", "/v1/me/agent-drafts").count, 1)
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let chat = try String(contentsOf: views.appendingPathComponent("SetupChatView.swift"), encoding: .utf8)
        XCTAssertTrue(chat.contains("if let start = model.coachStart, start.oneScreen, let words = start.words {"))
        XCTAssertTrue(chat.contains("CoachToolsGiven(tools: start.tools, start: true)"), "what's signed, drawn on Start's screen as Android draws it")
        // The intro's second line only where it adds something: a phone that can't approve yet, and not while Coach talks
        // first (its box is there, so approving isn't needed to begin).
        XCTAssertTrue(chat.contains("if model.tafs.isEmpty, model.approvalBlocked, !talksFirst {\n                // Before the first taf"))
        let tools = try String(contentsOf: views.appendingPathComponent("CoachToolsStep.swift"), encoding: .utf8)
        let start = try XCTUnwrap(tools.range(of: "private var startBody: some View {"))
        let rest = tools[start.upperBound...]
        let cardsAt = try XCTUnwrap(rest.range(of: "cards\n"))
        let foldAt = try XCTUnwrap(rest.range(of: "Button { folded.toggle() }"))
        XCTAssertLessThan(cardsAt.lowerBound, foldAt.lowerBound, "the Cards first, then the tools under one fold")
        let body = rest[..<(rest.range(of: "private func groupTools")?.lowerBound ?? rest.endIndex)]
        XCTAssertFalse(body.contains("group.line"), "no group lines up front on Start")
        // The alerts offer after sign-in is Android's one line.
        let needs = try String(contentsOf: views.appendingPathComponent("NeedsYouView.swift"), encoding: .utf8)
        let offer = try XCTUnwrap(needs.range(of: "struct AlertsOfferSheet: View {"))
        let sheet = needs[offer.upperBound...]
        XCTAssertTrue(sheet.contains("Text(Words.Alert.prompt)"))
        XCTAssertFalse(sheet.prefix(1500).contains("whenTafAsksSomethingOutside"))
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A phone with an approval key, as a real one has once Face ID is set up.
    private final class KeyedSigner: ApprovalSigning {
        var prompts: [String] = []
        var quiet: [String] = []
        var publicKeyDER: Data { Data([0x30, 0x59, 0x01]) }
        var approvalPublicKeyDER: Data { Data([0x30, 0x59, 0x02]) }
        func sign(_ message: Data, reason: String) async throws -> String {
            prompts.append(String(decoding: message, as: UTF8.self))
            return "signature"
        }
        func signConfirmed(_ message: Data) throws -> String {
            quiet.append(String(decoding: message, as: UTF8.self))
            return "signature"
        }
        func signApprovalConfirmed(_ message: Data) throws -> String {
            quiet.append("approval:" + String(decoding: message, as: UTF8.self))
            return "signature"
        }
    }

    private func keyedModel(_ signer: KeyedSigner) async -> AppModel {
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        Keychain.delete(AppModel.planqueAccount)
        Keychain.delete(AppModel.approvalKeyedAccount)
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let kiff = KIFFClient(baseURL: URL(string: "https://api.test")!, gatewayURL: URL(string: "https://mcp.test")!, token: "kiff_dev_x", session: session)
        let cloud = TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: session)
        let planque = PlanqueClient(baseURL: URL(string: "https://planque.test")!, session: session)
        let model = AppModel(signer: signer, kiff: kiff, cloud: cloud, planque: planque, vendorSignIn: StubVendor())
        // Ready whatever runs the tests, as `model(signer:)`: a Mac with no Touch ID isn't, and the signer here is a stub.
        model.readApprovalReadiness = { .ready }; model.checkApprovalReadiness()
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        StubProtocol.responses["GET /v1/setup"] = (200, Self.startJSON())
        StubProtocol.responses["GET /v1/me/devices"] = (200, #"{"devices":[{"id":"dev_phone01","this_device":true}]}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[]}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[]}"#)
        // KIFF's own preview of Coach's first start, worded for its one Card, as `startJSON` draws it (shown = signed).
        StubProtocol.responses["POST /v1/me/agent-drafts/preview"] = (200, Self.startPreview)
        StubProtocol.responses["POST /v1/connections/batch/preview"] = (200, Self.startPreview)
        // Signed in before this phone could approve: KIFF took no approval key then.
        StubProtocol.responses["POST /v1/me/device/approval-key"] = (503, #"{"error":"not now"}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        await model.loadSetup()
        return model
    }

    /// Approvals are set up at Start, not before sign-in: a phone KIFF holds no approval key for
    /// registers it under Start's one Face ID, before anything else goes to KIFF, and the pair is
    /// then signed by that key.
    func testStartRegistersTheApprovalKeyFirst() async throws {
        let signer = KeyedSigner()
        let model = await keyedModel(signer)
        XCTAssertTrue(model.approvalKeyUnheld, "signed in before KIFF took the key")
        let fingerprint = KIFFClient.fingerprint(signer.approvalPublicKeyDER)
        StubProtocol.responses["POST /v1/me/device/approval-key"] = (201, #"{"fingerprint":"\#(fingerprint)"}"#)
        StubProtocol.responses["POST /v1/keys"] = (201, #"{"id":"key_c","plaintext":"kiff_live_connector","roles":["connector"]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = (201, #"{"tenant":"t_01","device":"ab12","kept":true}"#)
        StubProtocol.responses["POST /v1/connections/batch"] = (200, "{}")
        StubProtocol.responses["POST /v1/me/agent-drafts"] = (201, #"{"id":"drf_s","agent_id":"setup","status":"confirmed","version":"v1","claim_secret":"kiff_claim_x","cards":[]}"#)
        StubProtocol.responses["POST /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.sent = []
        let given = await model.giveCoachTools()
        XCTAssertTrue(given, model.coachToolsError ?? "")
        XCTAssertEqual(signer.prompts, ["tafs.setup.v1|t_01"], "one Face ID")
        XCTAssertFalse(model.approvalKeyUnheld)
        let order = StubProtocol.sent.compactMap { r -> String? in
            guard let p = r.url?.path, r.httpMethod == "POST", ["/v1/me/device/approval-key", "/v1/connections/batch", "/v1/me/agent-drafts"].contains(p) else { return nil }
            return p
        }
        XCTAssertEqual(order, ["/v1/me/device/approval-key", "/v1/connections/batch", "/v1/me/agent-drafts"])
        XCTAssertTrue(signer.quiet.contains { $0.hasPrefix("approval:kiff.requests.v1\nt_01\n") }, "the pair, signed by the approval key: \(signer.quiet)")
        Keychain.delete(AppModel.planqueAccount)
        Keychain.delete(AppModel.approvalKeyedAccount)
    }

    /// A key KIFF still doesn't hold after Start tried: the one-Face-ID start sends nothing, not
    /// even the enrolment, and says why. The draft alone, also the approval key's, waits the same way.
    func testAnUnheldApprovalKeySignsNothing() async throws {
        let signer = KeyedSigner()
        let model = await keyedModel(signer)
        StubProtocol.sent = []
        let given = await model.giveCoachTools()
        XCTAssertFalse(given)
        XCTAssertTrue(model.approvalKeyUnheld)
        XCTAssertEqual(model.setupError, Words.Approval.keyNotAccepted, "it says why, in the line both phones use")
        XCTAssertNil(model.setupTaf)
        for path in ["/v1/accounts/t_01/enrolment", "/v1/connections/batch", "/v1/me/agent-drafts", "/v1/setup"] {
            XCTAssertFalse(StubProtocol.sent.contains { $0.httpMethod == "POST" && $0.url?.path == path }, path)
        }
        XCTAssertFalse(signer.quiet.contains { $0.hasPrefix("approval:") }, "the approval key signed nothing")

        StubProtocol.responses["GET /v1/setup"] = (200, Self.startJSON(pair: false))
        await model.loadSetup()
        XCTAssertEqual(model.coachStart?.together, false)
        StubProtocol.sent = []
        let alone = await model.giveCoachTools()
        XCTAssertFalse(alone)
        XCTAssertEqual(model.setupError, Words.Approval.keyNotAccepted + "\n" + Words.Approval.keyNotAcceptedSupport,
                       "from the second refusal in a row, where to write too")
        XCTAssertFalse(StubProtocol.sent.contains { $0.httpMethod == "POST" && $0.url?.path == "/v1/me/agent-drafts" }, "no draft alone either")
        Keychain.delete(AppModel.planqueAccount)
        Keychain.delete(AppModel.approvalKeyedAccount)
    }

    /// Sign-in never waits on Face ID: no screen of its own stands before it.
    func testSignInDoesntWaitOnApprovals() throws {
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let onboarding = try String(contentsOf: views.appendingPathComponent("OnboardingView.swift"), encoding: .utf8)
        XCTAssertTrue(onboarding.contains("Button { signInInApp() } label: {"), "Continue signs in at once")
        XCTAssertFalse(onboarding.contains("SignInGate"))
    }

    /// An account with Coach, whose tools and Cards are missing: `tools` carries the pair as a first
    /// start does (kiff/tafs#881). One Face ID, one signature by the approval key over both, the
    /// batch then the draft, and nothing claimed after it: Coach exists.
    func testCoachsMissingToolsGoUnderOneFaceIDOnAnAccountThatHasCoach() async throws {
        let connect = #"{"id":"connect","method":"POST","path":"/v1/connections/batch","gateway":true,"body":{"connections":[{"name":"taf_task"}]},"lines":["Hand tasks to your tafs"]}"#
        let draft = #"{"id":"draft","method":"POST","path":"/v1/me/agent-drafts","body":{"agent_id":"setup","label":"Coach","cards":[{"title":"Coach's tasks"}]},"card_title":"Coach's Card","cards":[{"title":"Tasks","lines":["Hand a task to a taf, up to 50 a day"]}]}"#
        let tools = #"{"state":"to_give","scheme":"kiff.requests.v1","requests":[\#(connect),\#(draft)],"connect":{"body":{"connections":[{"name":"taf_task"}]},"lines":["Hand tasks to your tafs"]}}"#
        let toGive = #"{"setup":\#(Self.setupJSON),"tools":\#(tools)}"#
        let read = try XCTUnwrap(TafsCloud.CoachTools.read(Data(toGive.utf8)))
        XCTAssertEqual(read.together?.together, true)
        XCTAssertEqual(read.card?.cardTitle, "Coach's Card", "KIFF's words for the Cards, drawn before signing")
        XCTAssertNil(TafsCloud.CoachTools.read(Data(toGive.replacingOccurrences(of: #","card_title":"Coach's Card","cards":[{"title":"Tasks","lines":["Hand a task to a taf, up to 50 a day"]}]"#, with: "").utf8))?.together,
                     "never Cards unread")

        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, toGive)
        await model.loadSetup()
        XCTAssertNotNil(model.setupTaf)
        StubProtocol.responses["POST /v1/connections/batch"] = (200, "{}")
        StubProtocol.responses["POST /v1/me/agent-drafts"] = (201, #"{"id":"drf_t","agent_id":"setup","status":"confirmed","version":"v2","cards":[]}"#)
        StubProtocol.thenRespond["POST /v1/me/agent-drafts"] = ["GET /v1/setup": (200, #"{"setup":\#(Self.setupJSON),"tools":{"state":"given"}}"#)]
        StubProtocol.sent = []
        let given = await model.giveCoachTools()
        XCTAssertTrue(given, model.coachToolsError ?? "")
        XCTAssertEqual(signer.prompts, ["tafs.coach-tools.v1|t_01"], "one Face ID")
        // The sheet says why it asks (the owner's iPad, 26 Nov: a fingerprint asked with no word of why).
        // This device's own form: the phone's sentence on iPhone and iPad, the Mac's on the Mac target.
        XCTAssertEqual(signer.reasons, [PromptReason.pick(Words.Coach.Prompt.giveCardWhy, mac: Words.Coach.Prompt.giveCardWhyMac)])
        XCTAssertEqual(PromptReason.pick(Words.Coach.Prompt.giveCardWhy, mac: Words.Coach.Prompt.giveCardWhyMac, isMac: true),
                       Words.Coach.Prompt.giveCardWhyMac, "a Mac's Touch ID continues its own 'tafs is trying to'")
        let order = StubProtocol.sent.compactMap { r -> String? in
            guard let p = r.url?.path, r.httpMethod == "POST", ["/v1/connections/batch", "/v1/me/agent-drafts", "/v1/setup"].contains(p) else { return nil }
            return p
        }
        XCTAssertEqual(order, ["/v1/connections/batch", "/v1/me/agent-drafts"], "the batch, then the draft, and no claim: Coach exists")
        let batch = try XCTUnwrap(sent("POST", "mcp.test", "/v1/connections/batch").first)
        let cards = try XCTUnwrap(sent("POST", "api.test", "/v1/me/agent-drafts").first)
        XCTAssertEqual(String(decoding: try XCTUnwrap(cards.httpBody), as: UTF8.self), #"{"agent_id":"setup","label":"Coach","cards":[{"title":"Coach's tasks"}]}"#, "as tafs cloud wrote it")
        let one = try XCTUnwrap(batch.value(forHTTPHeaderField: "KIFF-Device-Signature"))
        let other = try XCTUnwrap(cards.value(forHTTPHeaderField: "KIFF-Device-Signature"))
        XCTAssertTrue(one.contains(",v3=signature,with=sha256:") && other.contains(",v3=signature,with=sha256:"), "\(one) \(other)")
        XCTAssertEqual(one.prefix(while: { $0 != "," }), other.prefix(while: { $0 != "," }), "one signed_at")
        XCTAssertTrue(signer.quiet.contains { $0.hasPrefix("kiff.requests.v1\nt_01\n") }, "\(signer.quiet)")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// The phone enrols before anything goes to KIFF: an enrolment the connection server refuses
    /// (another device holds it) sends neither the batch nor the draft, so KIFF is left with no
    /// tools and no draft nobody claims.
    func testARefusedEnrolmentSendsNothingToKIFF() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        StubProtocol.responses["GET /v1/setup"] = (200, Self.startJSON())
        await model.loadSetup()
        StubProtocol.responses["POST /v1/keys"] = (201, #"{"id":"key_c","plaintext":"kiff_live_connector","roles":["connector"]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = (409, #"{"error":"this account is connected on another device"}"#)
        StubProtocol.sent = []
        let given = await model.giveCoachTools()
        XCTAssertFalse(given)
        XCTAssertTrue(sent("POST", "mcp.test", "/v1/connections/batch").isEmpty, "no batch")
        XCTAssertTrue(sent("POST", "api.test", "/v1/me/agent-drafts").isEmpty, "no draft")
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/setup").isEmpty)
        XCTAssertNil(model.setupTaf)
        XCTAssertNotNil(model.coachToolsError, "said on the step")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// With planque's window required, a phone with no approval key is refused its enrolment (`403 window_required`). It
    /// tries the key once more and, still without one, says what's missing: it doesn't ask planque again, and nothing goes
    /// to KIFF. (The plant: without the refusal's handling it says the generic error, and the words differ.)
    func testAnEnrolmentRefusedForTheWindowSaysWhatsMissingOnce() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        StubProtocol.responses["GET /v1/setup"] = (200, Self.startJSON())
        await model.loadSetup()
        StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = (403, #"{"error":"this needs the phone's approval key","code":"window_required"}"#)
        StubProtocol.sent = []
        let given = await model.giveCoachTools()
        XCTAssertFalse(given)
        XCTAssertEqual(sent("POST", "planque.test", "/v1/accounts/t_01/enrolment").count, 1, "asked once, never again")
        XCTAssertTrue(sent("POST", "mcp.test", "/v1/connections/batch").isEmpty, "no batch")
        XCTAssertTrue(sent("POST", "api.test", "/v1/me/agent-drafts").isEmpty, "no draft")
        XCTAssertEqual(model.coachToolsError, Words.Approval.addFaceIdFirst(device: "\(ThisDevice.kind)"))
        Keychain.delete(AppModel.planqueAccount)
    }

    /// With every tool connected, tafs cloud sends the draft alone: it goes signed as any setup
    /// call, under the same one Face ID. That's also the retry once KIFF refused a draft after the
    /// batch went in: the next Start reads it, and the pair is never sent again.
    func testCoachsDraftAloneGoesUnderTheSameFaceID() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        StubProtocol.responses["GET /v1/setup"] = (200, Self.startJSON(pair: false))
        await model.loadSetup()
        StubProtocol.responses["POST /v1/keys"] = (201, #"{"id":"key_c","plaintext":"kiff_live_connector","roles":["connector"]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = (201, #"{"tenant":"t_01","device":"ab12","kept":true}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts"] = (201, #"{"id":"drf_s","agent_id":"setup","status":"confirmed","version":"v1","claim_secret":"kiff_claim_x","cards":[]}"#)
        StubProtocol.responses["POST /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.sent = []
        let given = await model.giveCoachTools()
        XCTAssertTrue(given, model.coachToolsError ?? "")
        XCTAssertEqual(signer.prompts.count, 1)
        XCTAssertTrue(sent("POST", "mcp.test", "/v1/connections/batch").isEmpty, "no batch")
        let draft = try XCTUnwrap(sent("POST", "api.test", "/v1/me/agent-drafts").first)
        XCTAssertTrue(try XCTUnwrap(draft.value(forHTTPHeaderField: "KIFF-Device-Signature")).contains(",v1="), "signed as one request")
        XCTAssertEqual(model.setupTaf?.id, "taf-setup")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Shown = signed (3.1, as Android's): a start whose draft KIFF's own preview didn't word, here because the preview
    /// failed, is drawn again as out of date, and nothing goes: no batch, no draft.
    func testAStartKIFFsPreviewDidntWordSendsNothing() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        StubProtocol.responses["POST /v1/me/agent-drafts/preview"] = (503, #"{"error":"unavailable"}"#)
        StubProtocol.responses["POST /v1/connections/batch/preview"] = (503, #"{"error":"unavailable"}"#)
        StubProtocol.responses["GET /v1/setup"] = (200, Self.startJSON())
        await model.loadSetup()
        XCTAssertEqual(model.coachDraftCheck?.out, .refuse(why: "preview"))
        StubProtocol.responses["POST /v1/keys"] = (201, #"{"id":"key_c","plaintext":"kiff_live_connector","roles":["connector"]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = (201, #"{"tenant":"t_01","device":"ab12","kept":true}"#)
        StubProtocol.sent = []
        let given = await model.giveCoachTools()
        XCTAssertFalse(given)
        XCTAssertEqual(model.coachToolsError, Words.Version.outOfDateCard)
        XCTAssertTrue(sent("POST", "mcp.test", "/v1/connections/batch").isEmpty, "no batch")
        XCTAssertTrue(sent("POST", "api.test", "/v1/me/agent-drafts").isEmpty, "no draft")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// KIFF's lines on the Card step are drawn with no direction character (the check keeps them raw), and a Card whose lines
    /// show nothing is unworded: nothing is drawn as signed, so nothing is signed.
    func testTheCardStepDrawsKIFFsLinesWithNoDirectionCharacter() {
        let embedded = "Refunds up to "+"\u{202B}"+"500 EUR"+"\u{202C}"
        XCTAssertEqual(AppModel.drawnCardLines([[embedded, "See your tafs"]]), [["Refunds up to 500 EUR", "See your tafs"]])
        XCTAssertNil(AppModel.drawnCardLines([["See your tafs"], ["\u{2066}\u{2069}", " "]]), "a Card with nothing visible")
        XCTAssertEqual(AppModel.drawnCardLines([["a", "\u{200E}"]]), [["a"]], "an invisible line is dropped, not drawn blank")
    }

    /// Shown = signed, held at approval: tafs cloud's start changes between the read that was drawn and the one approved.
    /// The draft (or the batch) signed must be the bytes checked when drawn, so it's drawn again as out of date and nothing
    /// goes, even though KIFF's preview words the new draft too.
    private func startChangedAfterItWasDrawn(_ changed: String) async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        StubProtocol.responses["GET /v1/setup"] = (200, Self.startJSON())
        await model.loadSetup()
        XCTAssertEqual(model.coachDraftCheck?.out, .sign(lines: [["See your tafs, up to 500 a day"]]))
        XCTAssertNotNil(model.coachDraftCheck?.bytes)
        StubProtocol.responses["GET /v1/setup"] = (200, changed)
        StubProtocol.responses["POST /v1/keys"] = (201, #"{"id":"key_c","plaintext":"kiff_live_connector","roles":["connector"]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = (201, #"{"tenant":"t_01","device":"ab12","kept":true}"#)
        StubProtocol.sent = []
        let given = await model.giveCoachTools()
        XCTAssertFalse(given)
        XCTAssertEqual(model.coachToolsError, Words.Version.outOfDateCard)
        XCTAssertTrue(sent("POST", "mcp.test", "/v1/connections/batch").isEmpty, "no batch")
        XCTAssertTrue(sent("POST", "api.test", "/v1/me/agent-drafts").isEmpty, "no draft")
        // The step is drawn again from the read just made, checked again.
        let start = try XCTUnwrap(TafsCloud.CoachStart.read(Data(changed.utf8)))
        XCTAssertEqual(model.coachDraftCheck?.bytes, try JCS.canonical(try XCTUnwrap(start.draft).body))
        XCTAssertEqual(model.coachDraftCheck?.connections, start.connect.flatMap { try? JCS.canonical($0.body) })
        Keychain.delete(AppModel.planqueAccount)
    }

    func testADraftChangedAfterItWasDrawnIsNotSigned() async throws {
        let changed = Self.startJSON().replacingOccurrences(of: #""subject":"setup","title":"Coach's reads"}"#,
                                                            with: #""subject":"setup","title":"Coach's reads","grants":[{"action":"tafs_state_write"}]}"#)
        XCTAssertNotEqual(changed, Self.startJSON())
        try await startChangedAfterItWasDrawn(changed)
    }

    func testABatchChangedAfterItWasDrawnIsNotSigned() async throws {
        let changed = Self.startJSON().replacingOccurrences(of: #"{"connections":[{"name":"tafs_state"}]}"#,
                                                            with: #"{"connections":[{"name":"tafs_state"},{"name":"tafs_spend"}]}"#)
        XCTAssertNotEqual(changed, Self.startJSON())
        try await startChangedAfterItWasDrawn(changed)
    }

    /// A start the phone can't sign (a request to another route) starts Coach as before.
    func testAStartThePhoneCantSignStartsCoachAsBefore() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        StubProtocol.responses["GET /v1/setup"] = (200, Self.startJSON(draftPath: "/v1/me/agents"))
        await model.loadSetup()
        XCTAssertNil(model.coachTools, "nothing drawn as the step")
        StubProtocol.responses["POST /v1/keys"] = (201, #"{"id":"key_c","plaintext":"kiff_live_connector","roles":["connector"]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = (201, #"{"tenant":"t_01","device":"ab12","kept":true}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts"] = (201, #"{"id":"drf_s","agent_id":"setup","status":"confirmed","version":"v1","claim_secret":"kiff_claim_x","no_tools":true,"cards":[]}"#)
        StubProtocol.responses["POST /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.sent = []
        let started = await model.startSetup()
        XCTAssertTrue(started)
        XCTAssertEqual(body(sent("POST", "api.test", "/v1/me/agent-drafts").first)["no_tools"] as? Bool, true)
        XCTAssertTrue(StubProtocol.sent.allSatisfy { $0.url?.path != "/v1/me/agents" })
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Coach mode's Start also points KIFF's alerts at tafs cloud, with the same one Face ID
    /// (kiff/tafs#206): a paused run hears the owner's answer with no phone's alerts on.
    /// Kept already, nothing is registered again.
    func testStartSetupKeepsKIFFsAlertsWithTheSameFaceID() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        StubProtocol.responses["POST /v1/keys"] = (201, #"{"id":"key_c","plaintext":"kiff_live_connector","roles":["connector"]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = (201, #"{"tenant":"t_01","device":"ab12","kept":true}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts"] = (201, #"{"id":"drf_s","agent_id":"setup","status":"confirmed","version":"v1","claim_secret":"kiff_claim_x","no_tools":true,"cards":[]}"#)
        StubProtocol.responses["POST /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/alerts"] = (200, #"{"alerts":false}"#)
        StubProtocol.responses["POST /v1/me/alert-targets"] = (201, #"{"id":"at_1","signing_secret":"whsec_abcdefghijklmnopqrstuv"}"#)
        StubProtocol.responses["POST /v1/alerts"] = (200, #"{"alerts":true}"#)

        let started = await model.startSetup()
        XCTAssertTrue(started, model.setupError ?? "")
        XCTAssertEqual(signer.prompts, ["tafs.setup.v1|t_01"], "no Face ID of its own")
        let target = try XCTUnwrap(sent("POST", "api.test", "/v1/me/alert-targets").first)
        XCTAssertEqual(body(target)["url"] as? String, "https://cloud.test/v1/kiff/alerts")
        XCTAssertNotNil(target.value(forHTTPHeaderField: "KIFF-Device-Signature"))
        let kept = try XCTUnwrap(sent("POST", "cloud.test", "/v1/alerts").first)
        XCTAssertEqual(body(kept)["alert_target"] as? [String: String], ["id": "at_1", "signing_secret": "whsec_abcdefghijklmnopqrstuv"])

        // An account whose alerts are kept already registers nothing.
        let other = await self.model(signer: FaceIDSigner())
        StubProtocol.responses["POST /v1/keys"] = (201, #"{"id":"key_c","plaintext":"kiff_live_connector","roles":["connector"]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = (201, #"{"tenant":"t_01","device":"ab12","kept":true}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts"] = (201, #"{"id":"drf_s","agent_id":"setup","status":"confirmed","version":"v1","claim_secret":"kiff_claim_x","no_tools":true,"cards":[]}"#)
        StubProtocol.responses["POST /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/alerts"] = (200, #"{"alerts":true}"#)
        _ = await other.startSetup()
        XCTAssertTrue(sent("POST", "api.test", "/v1/me/alert-targets").isEmpty)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// The thread: each component at its first place, at its latest version; the plan is
    /// pinned, not in the thread; a component the app doesn't know is kept, to say it opens on another device.
    func testThreadFoldsComponents() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, """
        {"messages":[{"at":"2026-10-17T10:00:00.000Z","from":"owner","kind":"message","text":"Handle refunds from my Stripe","session":"s1"},
                     {"at":"2026-10-17T10:00:03.000Z","from":"taf","kind":"message","text":"Here's the plan.","session":"s1"}],
         "components":[
          {"at":"2026-10-17T10:00:02.000Z","session":"s1","run":"r1","seq":2,"component":{"type":"steps","id":"plan","title":"Connect Stripe","steps":[{"label":"Sign in","status":"active"}]}},
          {"at":"2026-10-17T10:00:04.000Z","session":"s1","run":"r1","seq":4,"component":{"type":"confirm","id":"which","text":"Which account?","options":[{"value":"live","label":"Live"},{"value":"test","label":"Test"}]}},
          {"at":"2026-10-17T10:00:05.000Z","session":"s1","run":"r1","seq":5,"component":{"type":"hologram","id":"future"}},
          {"at":"2026-10-17T10:00:06.000Z","session":"s1","run":"r1","seq":6,"component":{"type":"steps","id":"plan","title":"Connect Stripe","steps":[{"label":"Sign in","status":"done"}]}}]}
        """)
        await model.loadSetup()
        XCTAssertEqual(model.setupThread.plan?.component.steps?.first?.status, "done", "the latest version")
        XCTAssertEqual(model.setupThread.items.map(\.id), [
            "m|" + model.setupThread.messages[0].id, "m|" + model.setupThread.messages[1].id, "c|s1#which", "c|s1#future",
        ])
        XCTAssertEqual(model.setupThread.session, "s1")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A card that asks the owner comes after what Setup wrote with it (#58 B3), even when
    /// Setup showed it first; a card from an earlier turn stays where it was.
    func testACardComesAfterSetupsWords() throws {
        func at(_ s: Int) -> Date { Date(timeIntervalSince1970: 1_800_000_000 + Double(s)) }
        func shown(_ json: String, _ t: Int) throws -> ShownComponent {
            ShownComponent(firstAt: at(t), session: "s1", run: "r1", component: try SetupTests.component(json))
        }
        var thread = SetupThread()
        thread.messages = [
            TafsCloud.ChatMessage(at: at(0), from: .owner, text: "Refunds, please", session: "s1"),
            TafsCloud.ChatMessage(at: at(3), from: .taf, text: "I'll connect Stripe. Approve below.", session: "s1"),
            TafsCloud.ChatMessage(at: at(10), from: .owner, text: "[approval connect] approved, signed in", session: "s1"),
            TafsCloud.ChatMessage(at: at(12), from: .taf, text: "Connected.", session: "s1"),
        ]
        thread.components = [try shown(#"{"type":"approval","id":"connect","waits":"owner","grant":"g_01"}"#, 2),
                             try shown(#"{"type":"notice","id":"note","tone":"info","text":"Reading Stripe's tools"}"#, 11)]
        let order = thread.items.map(\.id)
        let connect = try XCTUnwrap(order.firstIndex(of: "c|s1#connect"))
        let words = try XCTUnwrap(order.firstIndex(of: "m|" + thread.messages[1].id))
        let answer = try XCTUnwrap(order.firstIndex(of: "m|" + thread.messages[2].id))
        XCTAssertEqual(connect, words + 1, "the card right after Setup's words")
        XCTAssertLessThan(connect, answer, "and before the owner's answer")
        XCTAssertLessThan(try XCTUnwrap(order.firstIndex(of: "c|s1#note")), try XCTUnwrap(order.firstIndex(of: "m|" + thread.messages[3].id)),
                          "a notice stays where it happened")
    }

    /// An answer with no time, from a tafs cloud that doesn't say, puts a card back at its own
    /// time, in line with what Coach said around it (kiff/tafs#385).
    func testAnAnsweredCardGoesBackToItsOwnTime() throws {
        func at(_ s: Int) -> Date { Date(timeIntervalSince1970: 1_800_000_000 + Double(s)) }
        var thread = SetupThread()
        thread.messages = [
            TafsCloud.ChatMessage(at: at(0), from: .owner, text: "Refunds, please", session: "s1"),
            TafsCloud.ChatMessage(at: at(3), from: .taf, text: "I'll connect Stripe. Approve below.", session: "s1"),
        ]
        var card = ShownComponent(firstAt: at(2), session: "s1", run: "r1", component: try SetupTests.component(#"{"type":"approval","id":"connect","waits":"owner","grant":"g_01"}"#))
        thread.components = [card]
        XCTAssertEqual(thread.items.last?.id, "c|s1#connect", "waiting, after Coach's words")
        card.answer = TafsCloud.CardAnswer(words: "Approved")
        thread.components = [card]
        XCTAssertEqual(thread.items.map(\.id), ["m|" + thread.messages[0].id, "c|s1#connect", "m|" + thread.messages[1].id], "answered, at its own time")
    }

    /// An answered card stays after the words that asked for it, and Coach's words after its
    /// answer come below it (kiff/tafs#423): a "Try again" never shows above the turn that offered it.
    func testAnAnsweredCardStaysAfterTheWordsThatAskedForItAndCoachsLaterWordsComeBelow() throws {
        func at(_ s: Int) -> Date { Date(timeIntervalSince1970: 1_800_000_000 + Double(s)) }
        var thread = SetupThread()
        thread.messages = [
            TafsCloud.ChatMessage(at: at(0), from: .owner, text: "Refunds, please", session: "s1"),
            TafsCloud.ChatMessage(at: at(3), from: .taf, text: "That didn't go through. Try again?", session: "s1"),
            TafsCloud.ChatMessage(at: at(12), from: .taf, text: "Done: it went through.", session: "s1"),
        ]
        var card = ShownComponent(firstAt: at(2), session: "s1", run: "r1", component: try SetupTests.component(#"{"type":"confirm","id":"retry","waits":"owner","text":"Try again?","options":[{"value":"yes","label":"Try again"}]}"#))
        card.answer = TafsCloud.CardAnswer(words: "Try again", at: at(10))
        thread.components = [card]
        XCTAssertEqual(thread.items.map(\.id), ["m|" + thread.messages[0].id, "m|" + thread.messages[1].id, "c|s1#retry", "m|" + thread.messages[2].id])
    }

    /// tafs cloud's answer time is read, with or without its fractional seconds.
    func testACardsAnswerTimeIsRead() throws {
        let decode = { (json: String) in try JSONDecoder().decode(TafsCloud.CardAnswer.self, from: Data(json.utf8)) }
        XCTAssertEqual(try decode(#"{"words":"Live","at":"2026-11-02T16:00:05.250Z"}"#).at, Date(timeIntervalSince1970: 1_793_635_205.25))
        XCTAssertEqual(try decode(#"{"words":"Live","at":"2026-11-02T16:00:05Z"}"#).at, Date(timeIntervalSince1970: 1_793_635_205))
        XCTAssertNil(try decode(#"{"words":"Live"}"#).at)
        XCTAssertNil(try decode(#"{"words":"Live","at":"soon"}"#).at, "a time it can't read is no time")
    }

    /// Coach can use a card's id again (kiff/tafs#387): a new card under an id used before
    /// waits for its own answer, by tafs cloud's key, else its conversation and id. An answer
    /// written before it appeared was to the earlier card.
    func testANewCardUnderAnIdUsedBeforeWaitsForItsOwnAnswer() throws {
        func at(_ s: Int) -> Date { Date(timeIntervalSince1970: 1_800_000_000 + Double(s)) }
        let confirm = try SetupTests.component(#"{"type":"confirm","id":"which","text":"Which account?","options":[{"value":"live","label":"Live"}]}"#)
        let answered = TafsCloud.CardAnswer(words: "Live")
        // Two conversations, no keys: two cards.
        let folded = SetupThread.fold([
            TafsCloud.Shown(at: at(1), session: "s1", run: "r1", component: confirm, answer: answered),
            TafsCloud.Shown(at: at(9), session: "s2", run: "r2", component: confirm),
        ])
        XCTAssertEqual(folded.map(\.ref), ["s1#which", "s2#which"])
        XCTAssertNotNil(folded[0].answer)
        XCTAssertNil(folded[1].answer, "the new card waits")
        // One conversation, tafs cloud's keys: two cards; the same key again is the same card.
        let keyed = SetupThread.fold([
            TafsCloud.Shown(at: at(1), session: "s1", run: "r1", component: confirm, answer: answered, key: "k1"),
            TafsCloud.Shown(at: at(9), session: "s1", run: "r2", component: confirm, key: "k2"),
            TafsCloud.Shown(at: at(10), session: "s1", run: "r2", component: confirm, key: "k2"),
        ])
        XCTAssertEqual(keyed.map(\.ref), ["k1", "k2"])
        var thread = SetupThread()
        thread.components = [keyed[1]]
        thread.messages = [TafsCloud.ChatMessage(at: at(2), from: .owner, text: "[confirm which] live", session: "s1")]
        XCTAssertNil(thread.answer(to: "which"), "an answer from before it appeared was the earlier card's")
        thread.messages.append(TafsCloud.ChatMessage(at: at(11), from: .owner, text: "[confirm which] live", session: "s1"))
        XCTAssertEqual(thread.answer(to: "which")?.text, "live")
    }

    /// A card answered in one conversation isn't answered in the next with the same id; a
    /// card answered here is the thread's once it holds the answer (kiff/tafs#387).
    func testACardCoachSendsAgainWithOtherWordsOpensAgainAndAnUnchangedOneStaysTaken() async throws {
        let model = await model(signer: FaceIDSigner())
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        let card = #"{"type":"confirm","id":"which","text":"Which account?","options":[{"value":"live","label":"Live"}]}"#
        let thread = { (component: String) in
            #"{"messages":[],"components":[{"at":"2026-10-31T10:00:00.000Z","session":"s1","run":"r1","seq":1,"key":"k1","component":\#(component)}]}"#
        }
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, thread(card))
        await model.loadSetup()
        let first = try XCTUnwrap(model.setupThread.components.first?.component)
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/which/answer"] = (200, #"{"session":"s1","run":"r1","status":"RUNNING"}"#)
        await model.answer(first, "live")
        XCTAssertTrue(model.isAnswered(first))
        // Read again unchanged, before the thread holds the answer: still taken.
        await model.loadSetupThread()
        XCTAssertTrue(model.isAnswered(first), "the same card read again stays taken")
        // Coach sends it again under the same key, with other words: open to answer.
        let updated = #"{"type":"confirm","id":"which","text":"Which of your two accounts?","options":[{"value":"live","label":"Live"}]}"#
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, thread(updated))
        await model.loadSetupThread()
        let second = try XCTUnwrap(model.setupThread.components.first?.component)
        XCTAssertEqual(second.text, "Which of your two accounts?")
        XCTAssertFalse(model.isAnswered(second), "a card sent again with other words waits for its own answer")
        Keychain.delete(AppModel.planqueAccount)
    }

    func testACardTakenInOneConversationIsntAnsweredInTheNext() async throws {
        let model = await model(signer: FaceIDSigner())
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        let card = #"{"type":"confirm","id":"which","text":"Which account?","options":[{"value":"live","label":"Live"}]}"#
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[{"at":"2026-10-31T10:00:00.000Z","session":"s1","run":"r1","seq":1,"key":"k1","component":\#(card)}]}"#)
        await model.loadSetup()
        let first = try XCTUnwrap(model.setupThread.components.first?.component)
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/which/answer"] = (200, #"{"session":"s1","run":"r1","status":"RUNNING"}"#)
        await model.answer(first, "live")
        XCTAssertTrue(model.isAnswered(first))
        // The next conversation's card has the same id and its own key.
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[{"at":"2026-10-31T11:00:00.000Z","session":"s2","run":"r9","seq":1,"key":"k2","component":\#(card)}]}"#)
        await model.loadSetupThread()
        XCTAssertFalse(model.isAnswered(first), "a new card under the id waits for its own answer")
        XCTAssertTrue(model.answered.contains("k1"))
        // Once the thread holds k1's answer, it's the thread's.
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[{"at":"2026-10-31T10:00:00.000Z","session":"s1","run":"r1","seq":1,"key":"k1","component":\#(card),"answer":{"state":"answered","words":"Live"}}]}"#)
        await model.loadSetupThread()
        XCTAssertTrue(model.answered.isEmpty)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Two owner messages with the same words at the same moment, each with tafs cloud's own
    /// id, are two; the same message twice shows once, so the list never has an id twice
    /// (kiff/tafs#374).
    func testAnOwnersMessageIsKeyedByTafsCloudsIdAndShowsOnce() {
        let at = Date(timeIntervalSince1970: 1_800_000_000)
        let a = TafsCloud.ChatMessage(at: at, from: .owner, text: "yes", session: "s1", serverID: "m_1")
        let b = TafsCloud.ChatMessage(at: at, from: .owner, text: "yes", session: "s1", serverID: "m_2")
        XCTAssertNotEqual(a.id, b.id)
        var thread = SetupThread()
        thread.messages = [a, b, a]
        let ids = thread.items.map(\.id)
        XCTAssertEqual(ids.count, 2)
        XCTAssertEqual(Set(ids).count, ids.count)
    }

    /// While Setup works, the chat shows it thinking and Send is Stop (#58 B1): from the
    /// owner's message until tafs cloud says the run ended; Stop cancels that run.
    func testThinkingUntilSetupAnswersAndStopCancels() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages"] = (200, #"{"session":"s1","new_session":true}"#)
        await model.loadSetup()
        XCTAssertFalse(model.setupThinking)

        // Sent, and tafs cloud doesn't see the run yet: thinking all the same.
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[],"working":null}"#)
        let delivered = await model.sendSetup("Make sure customers can get their refunds")
        XCTAssertTrue(delivered)
        XCTAssertTrue(model.setupThinking)

        // At work: thinking, and Stop names its session.
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[],"working":{"session":"s1","run":"r1"}}"#)
        await model.loadSetupThread()
        XCTAssertTrue(model.setupThinking)
        StubProtocol.responses["POST /v1/tafs/taf-setup/stop"] = (200, #"{"stopped":true}"#)
        await model.stopSetup()
        XCTAssertEqual(body(sent("POST", "cloud.test", "/v1/tafs/taf-setup/stop").last) as? [String: String], ["session": "s1"])

        // The run ended: no longer thinking.
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[],"working":null}"#)
        await model.loadSetupThread()
        XCTAssertFalse(model.setupThinking)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A message is streamed (#60): tafs cloud takes it on the stream route, Setup's words
    /// arrive as written, each tool call reloads the thread (the turn's words are recorded
    /// by then), and the end reloads it once more. Nothing goes through the plain route.
    func testSetupsAnswerStreams() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        await model.loadSetup()
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages/stream"] = (200, """
        event: session
        data: {"session":"s1","new_session":true}

        event: text
        data: {"text":"I'll connect "}

        event: text
        data: {"text":"**Stripe**."}

        event: activity
        data: {"tool":"planque"}

        event: end
        data: {"status":"COMPLETED","stop":"answered"}


        """)
        StubProtocol.sent = []
        let delivered = await model.sendSetup("Make sure customers can get their refunds")
        XCTAssertTrue(delivered)
        XCTAssertTrue(model.setupStreamWorks)
        await model.setupStream?.value
        XCTAssertNil(model.setupLive, "the stream ended")
        XCTAssertEqual(body(sent("POST", "cloud.test", "/v1/tafs/taf-setup/messages/stream").first)["text"] as? String,
                       "Make sure customers can get their refunds")
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs/taf-setup/messages").isEmpty, "not sent twice")
        XCTAssertGreaterThanOrEqual(sent("GET", "cloud.test", "/v1/tafs/taf-setup/conversation").count, 2, "at the tool call and at the end")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Stop while a message streams stops that message's chat, a new one included, not
    /// the thread's previous chat.
    func testStopWhileStreamingStopsItsOwnChat() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, """
        {"messages":[{"at":"2026-10-17T10:00:00.000Z","from":"owner","kind":"message","text":"earlier","session":"s_old"}],"components":[],"working":null}
        """)
        await model.loadSetup()
        // A stream the test drives: it says its chat, and stays open until the test ends it.
        var continuation: AsyncThrowingStream<TafsCloud.StreamEvent, Error>.Continuation?
        let events = AsyncThrowingStream<TafsCloud.StreamEvent, Error> { continuation = $0 }
        let stream = try XCTUnwrap(continuation)
        model.streamOpener = { _, _ in events }
        StubProtocol.responses["POST /v1/tafs/taf-setup/stop"] = (200, #"{"stopped":true}"#)
        let delivered = await model.sendSetup("start over")
        XCTAssertTrue(delivered)
        stream.yield(.session("s_new", newSession: true))
        for _ in 0..<2000 where model.setupLive?.session == nil { try await Task.sleep(nanoseconds: 1_000_000) }
        XCTAssertEqual(model.setupLive?.session, "s_new")
        await model.stopSetup()
        XCTAssertEqual(body(sent("POST", "cloud.test", "/v1/tafs/taf-setup/stop").last) as? [String: String], ["session": "s_new"],
                       "the new chat, not s_old")
        stream.yield(.end(status: "CANCELLED", stop: "cancelled"))
        stream.finish()
        await model.setupStream?.value
        XCTAssertNil(model.setupLive)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Improving a taf (kiff/tafs#107): opened from the taf's page, the conversation's first
    /// message goes to tafs cloud's improve route for that taf, which adds its context; the
    /// conversation then goes on as any other.
    func testImprovingATafSendsItsFirstMessageThroughImprove() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([HomeJSON.rae]))
        await model.refresh()
        await model.loadSetup()
        let rae = try XCTUnwrap(model.tafs.first { $0.name == "Rae" })
        StubProtocol.responses["POST /v1/tafs/depl_1/improve"] = (200, #"{"setup":"taf-setup","session":"s_imp","new_session":true}"#)
        model.improveTaf(rae.id)
        XCTAssertEqual(model.setupImproving?.id, "depl_1")
        let delivered = await model.sendSetup("How is it going?")
        XCTAssertTrue(delivered)
        XCTAssertEqual(body(sent("POST", "cloud.test", "/v1/tafs/depl_1/improve").last) as? [String: String], ["text": "How is it going?"])
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs/taf-setup/messages").isEmpty, "not as a plain Setup message")
        XCTAssertNil(model.setupImproving, "only the first message carries the taf")
        model.newSetupChat()
        XCTAssertNil(model.setupImproving)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Improve on one taf keeps its own box: Improve on another opens empty, and words that come back for the first go to the
    /// first's, never one Send from another taf's route (fails when every new conversation shares one box).
    func testImproveOnATafKeepsItsOwnBoxAndNeverAnotherTafs() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([HomeJSON.rae, HomeJSON.entry(agent: "example-other", name: "Other", id: "depl_9")]))
        await model.refresh()
        await model.loadSetup()
        let rae = try XCTUnwrap(model.tafs.first { $0.name == "Rae" })
        let other = try XCTUnwrap(model.tafs.first { $0.name == "Other" })
        model.improveTaf(rae.id)
        model.setupDraft = "refund up to 500"
        model.improveTaf(other.id)
        XCTAssertEqual(model.setupDraft, "", "another taf's Improve opens empty")
        model.newSetupChat()
        XCTAssertEqual(model.setupDraft, "", "a plain new conversation too")
        model.improveTaf(rae.id)
        XCTAssertEqual(model.setupDraft, "refund up to 500", "back on the first taf: its words")
        // A first message for the first taf that comes back after Improve on the other goes to the first's box.
        model.setupDraft = ""
        let box = model.takeSetupBox()
        model.improveTaf(other.id)
        model.giveBackSetup("and only under 50", to: box)
        XCTAssertEqual(model.setupDraft, "")
        model.improveTaf(rae.id)
        XCTAssertEqual(model.setupDraft, "and only under 50")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A new conversation whose first message was refused where it was written keeps its words once it's left: the next new
    /// conversation opens with them (fails when they stay in a box named after that send, which nothing names again).
    func testAFirstMessageRefusedInPlaceKeepsItsWordsOnceTheConversationIsLeft() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        await model.loadSetup()
        model.newSetupChat()
        let box = model.takeSetupBox()
        // Refused in place: the words come back on screen, in the box of that send.
        model.giveBackSetup("Chase my overdue invoices", to: box)
        XCTAssertEqual(model.setupDraft, "Chase my overdue invoices")
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation/s1"] = (200, #"{"messages":[]}"#)
        await model.openSetupChat("s1")
        XCTAssertEqual(model.setupDraft, "")
        model.newSetupChat()
        XCTAssertEqual(model.setupDraft, "Chase my overdue invoices", "a new conversation opens with them")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// No stream route (an older tafs cloud) or no way to it: the plain send takes the
    /// message. A refusal on the stream route is the owner's to see, and isn't sent again.
    func testWithoutAStreamThePlainSendTakesIt() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages"] = (200, #"{"session":"s1","new_session":true}"#)
        await model.loadSetup()
        StubProtocol.sent = []
        let plain = await model.sendSetup("hello")
        XCTAssertTrue(plain)
        XCTAssertEqual(sent("POST", "cloud.test", "/v1/tafs/taf-setup/messages").count, 1)
        XCTAssertFalse(model.setupStreamWorks)

        StubProtocol.responses["POST /v1/tafs/taf-setup/messages/stream"] = (429, #"{"error":"that's 10 messages in 10 minutes"}"#)
        StubProtocol.sent = []
        let refused = await model.sendSetup("again")
        XCTAssertFalse(refused)
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs/taf-setup/messages").isEmpty)
        XCTAssertEqual(model.setupUnsent.map(\.text), ["again"], "kept, marked not sent")
        XCTAssertEqual(model.setupUnsent.first?.why, "that's 10 messages in 10 minutes")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// tafs cloud's stream events, read: unknown ones skipped.
    func testStreamEventsAreRead() {
        func e(_ name: String, _ json: String) -> TafsCloud.StreamEvent? { TafsCloud.streamEvent(name, data: Data(json.utf8)) }
        XCTAssertEqual(e("session", #"{"session":"s1","new_session":true}"#), .session("s1", newSession: true))
        XCTAssertEqual(e("session", #"{"session":"s1","new_session":false,"run":"r2","message":{"id":"r2.in","at":"2026-10-28T09:00:00Z"}}"#),
                       .session("s1", newSession: false, run: "r2", message: "r2.in"))
        XCTAssertEqual(e("text", #"{"text":"a\nb"}"#), .text("a\nb"))
        XCTAssertEqual(e("activity", #"{"tool":"planque"}"#), .activity("planque"))
        // What Coach is doing, in tafs cloud's words (kiff/tafs#214).
        XCTAssertEqual(e("activity", #"{"tool":"planque","step":"Checking your Stripe connection…"}"#),
                       .activity("planque", step: "Checking your Stripe connection…"))
        XCTAssertEqual(e("activity", #"{"tool":"get_order","call_id":"c1"}"#), .activity("get_order", call: "c1"))
        // How a step ended, what the taf thinks, a message a resumed run wrote (kiff/tafs#285).
        XCTAssertEqual(e("step", #"{"call_id":"c1","status":"error"}"#), .step(call: "c1", status: "error"))
        XCTAssertEqual(e("thinking", #"{"text":"The order is paid."}"#), .thinking("The order is paid."))
        // The live line, with a step's words or Coach's progress note (docs/chat.md, "The live line").
        XCTAssertEqual(e("state", #"{"state":"working","words":"Miro las últimas ejecuciones"}"#), .state("working", words: "Miro las últimas ejecuciones"))
        XCTAssertEqual(e("state", #"{"state":"thinking","words":" "}"#), .state("thinking"))
        XCTAssertNil(e("state", "{}"))
        XCTAssertEqual(e("said", "{}"), .said)
        XCTAssertNil(e("step", "{}"))
        XCTAssertEqual(e("component", #"{"component":{}}"#), .component)
        XCTAssertEqual(e("end", #"{"status":"COMPLETED","stop":"answered"}"#), .end(status: "COMPLETED", stop: "answered"))
        // A failed run says what went through before it stopped (kiff/agents#249).
        XCTAssertEqual(e("end", #"{"status":"ERROR","stop":"","done":[{"tool":"create_refund","resource":"ch_1","invocation":"tc-1"},{"tool":"send_email"},{}]}"#),
                       .end(status: "ERROR", stop: "", done: [.init(tool: "create_refund", resource: "ch_1", invocation: "tc-1"), .init(tool: "send_email", resource: nil)]))
        // A run that failed for a reason tafs cloud names carries its code and words; blank ones are none.
        XCTAssertEqual(e("end", #"{"status":"ERROR","stop":"error","done":[],"code":"ai_unavailable","words":"Our AI provider isn't serving us right now."}"#),
                       .end(status: "ERROR", stop: "error", done: [], code: "ai_unavailable", words: "Our AI provider isn't serving us right now."))
        XCTAssertEqual(e("end", #"{"status":"ERROR","stop":"error","code":" ","words":""}"#), .end(status: "ERROR", stop: "error"))
        XCTAssertEqual(e("error", #"{"error":"x"}"#), .broken)
        XCTAssertNil(e("delta", #"{"kind":"tool_result"}"#))
        XCTAssertEqual(AppModel.activityWords("kiff_draft"), "Preparing the Card…")
        XCTAssertNil(AppModel.activityWords("show"))
    }

    /// Setup's Markdown is drawn, not shown as symbols (#58 B5).
    func testMarkdownIsDrawn() {
        let blocks = MarkdownBlock.parse("## The plan\nI will **connect** Stripe,\nthen:\n\n- read its `tools`\n2. propose rules\n\n```\nPostRefunds\n```")
        XCTAssertEqual(blocks.map(\.kind), [.heading, .paragraph, .bullet, .numbered(2), .code])
        let text = blocks.map { String($0.text.characters) }
        XCTAssertEqual(text, ["The plan", "I will connect Stripe,\nthen:", "read its tools", "propose rules", "PostRefunds"])
        XCTAssertFalse(text.joined().contains("*"), "no symbol is left")
        XCTAssertEqual(MarkdownText("**ab** cd").length, 5)
    }

    /// An approval is tafs cloud's to decide (kiff/tafs#413): the phone asks, signs exactly the
    /// message tafs cloud names, makes the call as given, and reports back signed; Coach hears
    /// the answer from tafs cloud, never from the phone. A confirm still answers with its value.
    func testAnApprovalIsAskedOfTafsCloudSignedAsNamedAndReportedBack() async throws {
        let signer = FaceIDSigner()
        let vendor = StubVendor()
        let model = await model(signer: signer, vendor: vendor)
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/which/answer"] = (200, #"{"session":"s1","run":"r1","status":"RUNNING"}"#)
        await model.loadSetup()

        // The connection: tafs cloud names the message, the prompt's words and planque's body.
        let pending = PlanqueTests.grantJSONFor(status: "pending")
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(pending)]}"#)
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/connect-stripe/approval"] = (200, #"{"outcome":"sign","ask":{"id":"ask_1","step":"connect","message":"tafs.connect.v1|t_01|g_01|\#(PlanqueTests.digest)","reason":"Connect Stripe to Refunds","planque":{"grant":"g_01","body":{"digest":"\#(PlanqueTests.digest)"}}}}"#)
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/connect-stripe/approval/ask_1"] = (200, #"{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/approve"] = (200, #"{"status":"approved","sign_in_url":"https://access.stripe.com/a","expires_at":"2026-10-17T10:15:00Z"}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/confirm"] = (200, PlanqueTests.grantJSONFor(status: "connected"))
        vendor.callback = URL(string: "tafs://planque/signed-in?tenant=t_01&grant=g_01&confirm=c0de")
        await model.refreshConnections()
        StubProtocol.sent = []
        let connect = try SetupTests.component(#"{"type":"approval","id":"connect-stripe","grant":"g_01"}"#)
        await model.approve(connect, shown: model.grants.first?.digest, shownDraft: nil)
        let asked = sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/connect-stripe/approval")
        XCTAssertEqual(body(asked.last)["grant"] as? String, "g_01")
        XCTAssertEqual(body(asked.last)["shown_digest"] as? String, PlanqueTests.digest)
        XCTAssertTrue(asked.last?.value(forHTTPHeaderField: "Planque-Device-Signature")?.hasPrefix("t=") ?? false, "the read proof, for planque")
        XCTAssertEqual(signer.prompts, ["tafs.connect.v1|t_01|g_01|\(PlanqueTests.digest)"], "one Face ID, over exactly the message tafs cloud named")
        let approve = body(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/approve").last)
        XCTAssertEqual(approve["digest"] as? String, PlanqueTests.digest)
        XCTAssertNil(approve["kiff_profile"], "the body the phone built from what it showed: no words shown, none signed")
        XCTAssertEqual(vendor.opened.count, 1)
        let reported = sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/connect-stripe/approval/ask_1").last
        XCTAssertEqual(body(reported)["result"] as? String, "connected")
        XCTAssertNil(body(reported)["answer"], "the phone never builds an answer")
        let header = reported?.value(forHTTPHeaderField: "KIFF-Device-Signature") ?? ""
        XCTAssertTrue(header.hasPrefix("t=") && header.contains(",v1=signature"), "signed as a setup call")
        XCTAssertTrue(signer.quiet.contains { $0.hasPrefix("kiff.request.v1\nt_01\nPOST\n/v1/tafs/taf-setup/components/connect-stripe/approval/ask_1\n") })
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/connect-stripe/answer").isEmpty, "Coach hears it from tafs cloud")
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs/taf-setup/messages").isEmpty, "never a message in the old form")
        XCTAssertNil(model.cardNotes["connect-stripe"])
        XCTAssertNil(model.connecting)

        // The Cards over it: KIFF's draft, at exactly the version tafs cloud names.
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "connected"))]}"#)
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/refunds-card/approval"] = (200, #"{"outcome":"sign","ask":{"id":"ask_2","step":"cards","message":"tafs.cards.v1|t_01|d_01|v3","reason":"Give refunds its Card","kiff":{"draft":"d_01","version":"v3"}}}"#)
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/refunds-card/approval/ask_2"] = (200, #"{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts/d_01/confirm"] = (200, #"{"id":"d_01","agent_id":"refunds","status":"confirmed","version":"v3"}"#)
        await model.refreshConnections()
        StubProtocol.sent = []
        let cards = try SetupTests.component(#"{"type":"approval","id":"refunds-card","grant":"g_01","draft":"d_01"}"#)
        await model.approve(cards, shown: model.grants.first?.digest, shownDraft: "v3")
        XCTAssertEqual(body(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/refunds-card/approval").last)["shown_draft"] as? String, "v3")
        XCTAssertEqual(signer.prompts.last, "tafs.cards.v1|t_01|d_01|v3")
        XCTAssertEqual(body(sent("POST", "api.test", "/v1/me/agent-drafts/d_01/confirm").last)["version"] as? String, "v3")
        XCTAssertTrue(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/approve").isEmpty)
        XCTAssertEqual(body(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/refunds-card/approval/ask_2").last)["result"] as? String, "confirmed")
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/refunds-card/answer").isEmpty)
        XCTAssertEqual(signer.prompts.count, 2, "one Face ID per approval")

        let which = try SetupTests.component(#"{"type":"confirm","id":"which","text":"Which?","options":[{"value":"test","label":"Test"},{"value":"live","label":"Live"}]}"#)
        await model.answer(which, "test")
        XCTAssertEqual(body(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/which/answer").last)["answer"] as? String, "test")
        XCTAssertTrue(model.isAnswered(which))
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A taf with no app (docs/api.md): its card names KIFF's draft and no grant. It says what it approves only in tafs
    /// cloud's checked words, on its mark that this fingerprint signs the draft, and only then is Approve offered. With no
    /// words, nothing is asked or signed. Approve sends no grant key and the draft's version tafs cloud read, signs only
    /// the draft's `cards` step, and refuses any other step. As Android's `approveCoach`.
    func testANoAppCardIsApprovedOnlyUnderTafsCloudsCheckedWords() async throws {
        // Its words: only on the mark, with a title, a text and the draft's version, drawn with no direction character.
        let marked = #"{"type":"approval","id":"set-up","draft":"d_09","signs":{"card":true,"takes":"fingerprint"},"draft_version":"v7","title":"Set up Mail\u202Eecho","text":"No app is connected and it has no Card, so it can't act in any app or move money. Approve to set it up."}"#
        let card = try SetupTests.component(marked)
        XCTAssertTrue(card.isNoApp)
        XCTAssertEqual(card.noAppWords?.title, "Set up Mailecho", "no direction character")
        XCTAssertEqual(card.noAppWords?.draftVersion, "v7")
        // Approve takes two sources: tafs cloud's words, and this phone's own read of KIFF's draft agreeing with them.
        func kiffDraft(_ fields: String) throws -> KIFFClient.AgentDraft {
            try KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: Data(#"{"id":"d_09","agent_id":"mail-echo",\#(fields)}"#.utf8))
        }
        let agrees = try kiffDraft(#""status":"draft","version":"v7","no_tools":true,"cards":[]"#)
        XCTAssertFalse(SetupApproval.offersApprove(card, kiffDraft: nil), "tafs cloud's words alone: no Approve")
        XCTAssertTrue(SetupApproval.offersApprove(card, kiffDraft: agrees))
        for (why, fields) in [
            ("a Card in KIFF's draft", #""status":"draft","version":"v7","no_tools":true,"cards":[{"grants":[{"action":"send_mail"}]}]"#),
            ("Cards not read", #""status":"draft","version":"v7","no_tools":true"#),
            ("another version", #""status":"draft","version":"v8","no_tools":true,"cards":[]"#),
            ("already signed", #""status":"confirmed","version":"v7","no_tools":true,"cards":[]"#),
        ] {
            XCTAssertFalse(SetupApproval.offersApprove(card, kiffDraft: try kiffDraft(fields)), why)
        }
        let unsignable = [
            #"{"type":"approval","id":"set-up","draft":"d_09","title":"Set up Mail echo","text":"Approve"}"#,
            #"{"type":"approval","id":"set-up","draft":"d_09","signs":{"card":false,"takes":"none"},"draft_version":"v7","title":"Set up Mail echo","text":"Approve"}"#,
            #"{"type":"approval","id":"set-up","draft":"d_09","signs":{"card":true},"draft_version":"v7","title":"Set up Mail echo","text":"  "}"#,
            #"{"type":"approval","id":"set-up","draft":"d_09","signs":{"card":true},"title":"Set up Mail echo","text":"No app."}"#,
            #"{"type":"approval","id":"set-up","draft":"d_09","signs":{"card":true}}"#,
        ]
        for json in unsignable {
            let c = try SetupTests.component(json)
            // A blank text is no text: words with a title alone, approved only over KIFF's lines, and this draft has none.
            if json.contains(#""text":"  ""#) { XCTAssertNil(c.noAppWords?.text, json) } else { XCTAssertNil(c.noAppWords, json) }
            XCTAssertFalse(SetupApproval.offersApprove(c, kiffDraft: agrees), "no words drawn, no Approve: \(json)")
        }
        // Read and marked as nothing to sign (`signs.card` false, no words of its own): said at once, in tafs cloud's words
        // when it sends some, never "Reading…", and still no Approve. Without `signs`, or marked true, it isn't. As Android's.
        let marked0 = try SetupTests.component(unsignable[1])
        XCTAssertTrue(marked0.unsignableNoApp)
        XCTAssertNil(marked0.unsignableWords, "no words of tafs cloud's: the app's own line")
        let said = try SetupTests.component(#"{"type":"approval","id":"set-up","draft":"d_09","signs":{"card":false,"takes":"none","words":"This approval doesn't name its connection yet.\u202E"}}"#)
        XCTAssertEqual(said.unsignableWords, "This approval doesn't name its connection yet.", "tafs cloud's words, no direction character")
        for json in [unsignable[0], unsignable[2], unsignable[4]] {
            XCTAssertFalse(try SetupTests.component(json).unsignableNoApp, "not marked false: still read as before: \(json)")
        }
        XCTAssertEqual(marked0.notDrawnWhy(listed: []), "no-app card marked unsignable (draft, no grant, signs.card false)")
        XCTAssertEqual(try SetupTests.component(unsignable[0]).notDrawnWhy(listed: []), "no-app card without its words yet")
        let unlisted = try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_secret"}"#)
        XCTAssertEqual(unlisted.notDrawnWhy(listed: ["g_01", "g_02"]), "card's grant not in planque's list (2 listed)")
        XCTAssertFalse(unlisted.notDrawnWhy(listed: []).contains("g_secret"), "never an id")

        // A card with a grant isn't a no-app card, and offers Approve as before.
        let withGrant = try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_01","draft":"d_09","signs":{"card":true},"draft_version":"v7","title":"T","text":"X"}"#)
        XCTAssertFalse(withGrant.isNoApp)
        XCTAssertNil(withGrant.noAppWords)
        XCTAssertTrue(SetupApproval.offersApprove(withGrant, kiffDraft: nil))

        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[]}"#)
        await model.loadSetup()

        // No words: nothing asked of tafs cloud, nothing signed, and the card says it's out of date.
        StubProtocol.sent = []
        await model.approve(try SetupTests.component(unsignable[0]), shown: nil, shownDraft: "v7")
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/set-up/approval").isEmpty)
        XCTAssertTrue(signer.prompts.isEmpty)
        XCTAssertEqual(model.cardNotes["set-up"], Words.Version.outOfDateCard)

        // tafs cloud's words, but KIFF's draft not read on this phone: nothing asked, nothing signed.
        StubProtocol.sent = []
        await model.approve(card, shown: nil, shownDraft: nil)
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/set-up/approval").isEmpty, "KIFF's draft not yet read")
        XCTAssertTrue(signer.prompts.isEmpty)

        // KIFF's draft read, agreeing: no Card, unsigned, at the words' version.
        StubProtocol.responses["GET /v1/me/agent-drafts/d_09"] = (200, #"{"id":"d_09","agent_id":"mail-echo","status":"draft","version":"v7","no_tools":true,"cards":[]}"#)
        let read = await model.readCardDraft("d_09")
        XCTAssertTrue(read)

        // tafs cloud asks for a connection on it: never signed.
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/set-up/approval"] = (200, #"{"outcome":"sign","ask":{"id":"ask_9","step":"connect","message":"tafs.connect.v1|t_01|g_01|\#(PlanqueTests.digest)","reason":"Connect","planque":{"grant":"g_01","body":{"digest":"\#(PlanqueTests.digest)"}}}}"#)
        await model.approve(card, shown: nil, shownDraft: nil)
        XCTAssertTrue(signer.prompts.isEmpty, "a no-app card signs its draft and nothing else")
        XCTAssertEqual(model.cardNotes["set-up"], AppModel.askNotThisCards)

        // Signed: no grant key, the version tafs cloud read, one Face ID over the draft's message, KIFF's confirm, the report.
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/set-up/approval"] = (200, #"{"outcome":"sign","ask":{"id":"ask_10","step":"cards","message":"tafs.cards.v1|t_01|d_09|v7","reason":"Set up Mail echo","key":"critical","kiff":{"draft":"d_09","version":"v7"}}}"#)
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/set-up/approval/ask_10"] = (200, #"{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts/d_09/confirm"] = (200, #"{"id":"d_09","agent_id":"mail-echo","status":"confirmed","version":"v7","no_tools":true}"#)
        StubProtocol.sent = []
        await model.approve(card, shown: nil, shownDraft: "v1")
        let asked = body(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/set-up/approval").last)
        XCTAssertNil(asked["grant"], "no grant key at all")
        XCTAssertEqual(asked["draft"] as? String, "d_09")
        XCTAssertEqual(asked["shown_draft"] as? String, "v7", "the version tafs cloud read for the words drawn")
        XCTAssertNil(asked["can"])
        XCTAssertEqual(signer.prompts, ["tafs.cards.v1|t_01|d_09|v7"])
        XCTAssertEqual(body(sent("POST", "api.test", "/v1/me/agent-drafts/d_09/confirm").last)["version"] as? String, "v7")
        XCTAssertEqual(body(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/set-up/approval/ask_10").last)["result"] as? String, "confirmed")
        XCTAssertNil(model.connecting)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// planque holds a fresh sign-in and answers the approval `signed_in` with no link and a one-use
    /// `confirm` code (the account's Google sign-in, say): this phone confirms it with that code,
    /// then reports what planque says, `listed`, with no second sign-in. Unconfirmed, planque would
    /// revoke it at `confirm_by`. A `signed_in` with no code is never taken as done.
    func testASignInPlanqueHoldsIsConfirmedWithItsCodeThenGoesOn() async throws {
        let signer = FaceIDSigner()
        let vendor = StubVendor()
        let model = await model(signer: signer, vendor: vendor)
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/connect-sheets/approval"] = (200, #"{"outcome":"sign","ask":{"id":"ask_1","step":"connect","message":"tafs.connect.v1|t_01|g_01|\#(PlanqueTests.digest)","reason":"Connect Google Sheets","planque":{"grant":"g_01","body":{"digest":"\#(PlanqueTests.digest)"}}}}"#)
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/connect-sheets/approval/ask_1"] = (200, #"{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}"#)
        await model.loadSetup()
        let held = PlanqueTests.grantJSONFor(status: "signed_in", signedIn: true).replacingOccurrences(of: #""status":"signed_in","#, with: #""status":"signed_in","confirm":"c0de","confirm_by":"2026-11-13T15:10:00Z","#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "pending"))]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/approve"] = (200, held)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/confirm"] = (200, PlanqueTests.grantJSONFor(status: "listed", signedIn: true))
        await model.refreshConnections()
        StubProtocol.sent = []
        await model.approve(try SetupTests.component(#"{"type":"approval","id":"connect-sheets","grant":"g_01"}"#), shown: model.grants.first?.digest, shownDraft: nil)
        let confirm = try XCTUnwrap(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/confirm").first, "confirmed, or planque revokes it")
        XCTAssertEqual(body(confirm)["confirm"] as? String, "c0de", "the code planque gave")
        XCTAssertEqual(body(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/connect-sheets/approval/ask_1").last)["result"] as? String,
                       "listed", "as planque answers the confirm: signed in, its tools next")
        XCTAssertTrue(vendor.opened.isEmpty, "no second sign-in")
        XCTAssertNil(model.lastError)

        // Connect apps' own path: confirmed the same way, and approved.
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "pending"))]}"#)
        await model.refreshConnections()
        StubProtocol.sent = []
        let done = await model.connect(grantID: "g_01", shown: model.grants.first?.digest)
        XCTAssertEqual(done?.status, "listed")
        XCTAssertEqual(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/confirm").count, 1)
        XCTAssertNil(model.lastError)

        // signed_in with no code: nothing to confirm with, so it isn't done.
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/approve"] = (200, PlanqueTests.grantJSONFor(status: "signed_in", signedIn: true))
        await model.refreshConnections()
        StubProtocol.sent = []
        let unconfirmed = await model.connect(grantID: "g_01", shown: model.grants.first?.digest)
        XCTAssertNil(unconfirmed)

        // tafs cloud still finds it waiting: its own line goes on the card, as it is.
        let line = "Your sign-in went through, but it isn't confirmed yet. Approve again to confirm it."
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/connect-sheets/approval/ask_1"] = (409, #"{"error":"\#(line)","code":"sign_in_not_confirmed"}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "pending"))]}"#)
        await model.refreshConnections()
        await model.approve(try SetupTests.component(#"{"type":"approval","id":"connect-sheets","grant":"g_01"}"#), shown: model.grants.first?.digest, shownDraft: nil)
        XCTAssertEqual(model.cardNotes["connect-sheets"], line, "never as an answer that didn't arrive")
        XCTAssertTrue(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/confirm").isEmpty)
        XCTAssertTrue(vendor.opened.isEmpty)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Connect first (contract 5 on kiff/agents#91): the first approval signs in and planque
    /// only lists the vendor's tools; the second approves the tools Setup chose, with no
    /// second sign-in. Each reports what came of it; tafs cloud answers. A held sign-in shows on the Card tab.
    func testConnectFirstThenApproveTheTools() async throws {
        let signer = FaceIDSigner()
        let vendor = StubVendor()
        let model = await model(signer: signer, vendor: vendor)
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        for (id, n) in [("connect-stripe", 1), ("stripe-tools", 2)] {
            StubProtocol.responses["POST /v1/tafs/taf-setup/components/\(id)/approval"] = (200, #"{"outcome":"sign","ask":{"id":"ask_\#(n)","step":"connect","message":"tafs.connect.v1|t_01|g_01|\#(PlanqueTests.digest)","reason":"Connect Stripe to Refunds","planque":{"grant":"g_01","body":{"digest":"\#(PlanqueTests.digest)"}}}}"#)
            StubProtocol.responses["POST /v1/tafs/taf-setup/components/\(id)/approval/ask_\(n)"] = (200, #"{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}"#)
        }
        await model.loadSetup()

        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "pending"))]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/approve"] = (200, #"{"status":"approved","sign_in_url":"https://access.stripe.com/a","expires_at":"2026-10-17T10:15:00Z"}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/confirm"] = (200, PlanqueTests.grantJSONFor(status: "listed", signedIn: true))
        StubProtocol.thenRespond["POST /v1/accounts/t_01/grants/g_01/confirm"] = [
            "GET /v1/accounts/t_01/grants": (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "listed", signedIn: true))]}"#)]
        vendor.callback = URL(string: "tafs://planque/signed-in?tenant=t_01&grant=g_01&confirm=c0de")
        await model.refreshConnections()
        await model.approve(try SetupTests.component(#"{"type":"approval","id":"connect-stripe","grant":"g_01"}"#), shown: model.grants.first?.digest, shownDraft: nil)
        XCTAssertEqual(body(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/connect-stripe/approval/ask_1").last)["result"] as? String,
                       "connected", "a listed grant is reported as connected")
        XCTAssertTrue(model.grants.first?.listed ?? false)
        XCTAssertTrue(model.grants.first?.holdsSignIn ?? false)

        // Setup set the tools: pending again, the sign-in held. Approving connects at once.
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "pending", signedIn: true))]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/approve"] = (200, PlanqueTests.grantJSONFor(status: "connected", signedIn: true))
        StubProtocol.thenRespond["POST /v1/accounts/t_01/grants/g_01/approve"] = [
            "GET /v1/accounts/t_01/grants": (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "connected", signedIn: true))]}"#)]
        await model.refreshConnections()
        XCTAssertTrue(model.grants.first?.holdsSignIn ?? false, "a pending grant with a held sign-in is shown")
        StubProtocol.sent = []
        await model.approve(try SetupTests.component(#"{"type":"approval","id":"stripe-tools","grant":"g_01"}"#), shown: model.grants.first?.digest, shownDraft: nil)
        XCTAssertEqual(body(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/stripe-tools/approval/ask_2").last)["result"] as? String, "connected")
        XCTAssertEqual(vendor.opened.count, 1, "no second sign-in")
        XCTAssertTrue(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/confirm").isEmpty)
        XCTAssertEqual(signer.prompts.count, 2, "one Face ID per approval")
        XCTAssertTrue(model.grants.first?.connected ?? false)
        XCTAssertNil(model.lastError)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A new taf is tafs cloud's to set up: the phone never starts
    /// one from Coach's result, and its card says it's setting up until tafs cloud answers.
    func testTheHandOverIsTafsCloudsToMake() async throws {
        let model = await model(signer: FaceIDSigner())
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, """
        {"messages":[],"components":[
          {"at":"2026-10-17T10:00:06.000Z","session":"s1","run":"r1","seq":6,"component":{"type":"result","id":"done","taf":{"agent":"refunds-x","name":"Refunds","job":"refunds","draft":"drf_s1"},"text":"Done."}}]}
        """)
        StubProtocol.sent = []
        await model.loadSetup()
        for _ in 0..<10 { await Task.yield(); try await Task.sleep(nanoseconds: 20_000_000) }
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs").isEmpty, "the phone starts no taf")
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs/taf-setup/messages").isEmpty, "nor tells Coach anything")
        XCTAssertEqual(model.setupThread.handOver("s1#done", listed: false), .settingUp)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// The card draws tafs cloud's answer to the result: set up (the list is read again once
    /// for a taf it set up that isn't listed yet), or why it wasn't, with no Try again: Coach
    /// heard it from tafs cloud and hands it over again.
    func testTheHandOverCardShowsTafsCloudsAnswer() async throws {
        let model = await model(signer: FaceIDSigner())
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, """
        {"messages":[],"components":[
          {"at":"2026-10-17T10:00:06.000Z","session":"s1","run":"r1","seq":6,"component":{"type":"result","id":"done","taf":{"agent":"refunds-x","name":"Refunds","job":"refunds","draft":"drf_s1"},"text":"Done."},
           "answer":{"state":"answered","words":"Set up","at":"2026-10-17T10:00:09.000Z","by":"tafs cloud","outcome":{"taf_id":"taf-new"}}},
          {"at":"2026-10-17T10:01:00.000Z","session":"s1","run":"r2","seq":9,"component":{"type":"result","id":"again","taf":{"agent":"orders-x","name":"Orders","job":"orders","draft":"drf_s2"},"text":"Done."},
           "answer":{"state":"answered","words":"It didn't go through","at":"2026-10-17T10:01:02.000Z","by":"tafs cloud","outcome":{"failed":"the account already has a taf named Orders."}}}]}
        """)
        StubProtocol.sent = []
        await model.loadSetup()
        let shown = try XCTUnwrap(model.setupThread.components.first { $0.id == "done" })
        XCTAssertEqual(shown.answer?.by, "tafs cloud")
        XCTAssertEqual(shown.answer?.outcome?.tafID, "taf-new")
        XCTAssertEqual(model.setupThread.handOver("s1#done", listed: false), .setUp)
        XCTAssertEqual(model.setupThread.handOver("s1#again", listed: false), .failed("the account already has a taf named Orders."))
        for _ in 0..<50 where sent("GET", "cloud.test", "/v1/home").isEmpty { await Task.yield(); try await Task.sleep(nanoseconds: 20_000_000) }
        XCTAssertFalse(sent("GET", "cloud.test", "/v1/home").isEmpty, "the list is read again for the taf tafs cloud set up")
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs").isEmpty)
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs/taf-setup/messages").isEmpty, "Coach hears a failure from tafs cloud, not the phone")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A taf made with no plan: the hand-over card's answer carries tafs cloud's words
    /// (`outcome.plan_needed.words`), and the card says them; it's still set up. Words that
    /// aren't words, or none, say nothing.
    func testAHandOverMadeWithNoPlanSaysSo() throws {
        func outcome(_ json: String) throws -> TafsCloud.CardAnswer.Outcome? {
            try JSONDecoder().decode(TafsCloud.CardAnswer.self, from: Data(#"{"state":"answered","words":"Set up","outcome":\#(json)}"#.utf8)).outcome
        }
        let none = try XCTUnwrap(outcome(#"{"taf_id":"taf-new","plan_needed":{"words":"Choose a plan to start it."}}"#))
        XCTAssertEqual(none.tafID, "taf-new")
        XCTAssertEqual(none.planNeeded, "Choose a plan to start it.")
        XCTAssertNil(try outcome(#"{"taf_id":"taf-new"}"#)?.planNeeded)
        XCTAssertNil(try outcome(#"{"taf_id":"taf-new","plan_needed":{"words":" "}}"#)?.planNeeded)
        XCTAssertEqual(try outcome(#"{"taf_id":"taf-new","plan_needed":{"words":7}}"#)?.tafID, "taf-new", "the rest still reads")
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let chat = try String(contentsOf: views.appendingPathComponent("SetupChatView.swift"), encoding: .utf8)
        XCTAssertTrue(chat.contains("case .setUp:\n                if let words = model.setupThread.planNeeded(shown.ref) {"),
                      "on the card that says it's set up")
    }

    /// What tafs cloud answered itself is only shown: an approval already connected with no
    /// Cards to confirm, or a Card KIFF already confirmed, signs nothing here. The phone asks
    /// no Face ID, approves nothing at planque, and never answers the card.
    func testWhatTafsCloudAnsweredItselfIsOnlyShownAndNothingIsSigned() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[],"working":null}"#)
        await model.loadSetup()
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "connected", signedIn: true))]}"#)
        await model.refreshConnections()
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/refund-reads/approval"] = (200, #"{"outcome":"answered","answer":"failed: Stripe is already connected; nothing new to approve","note":"Stripe is already connected. There's nothing new to approve, so nothing was approved.","session":"s1","run":"r1"}"#)
        StubProtocol.sent = []
        let card = try SetupTests.component(#"{"type":"approval","id":"refund-reads","grant":"g_01"}"#)
        await model.approve(card, shown: model.grants.first?.digest, shownDraft: nil)
        XCTAssertTrue(signer.prompts.isEmpty, "no Face ID: there was nothing to sign")
        XCTAssertTrue(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/approve").isEmpty)
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/refund-reads/answer").isEmpty, "the phone never answers the card")
        XCTAssertEqual(model.cardNotes["refund-reads"], "Stripe is already connected. There's nothing new to approve, so nothing was approved.", "tafs cloud's words, as sent")
        XCTAssertTrue(model.isAnswered(card))

        // The Card confirmed earlier, with its own signature: tafs cloud says so, the card says "Already approved".
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/refund-card/approval"] = (200, #"{"outcome":"answered","answer":"already approved: Stripe is connected and its Card is confirmed","note":"Already approved","session":"s1","run":"r1"}"#)
        StubProtocol.sent = []
        let cards = try SetupTests.component(#"{"type":"approval","id":"refund-card","grant":"g_01","draft":"d_01"}"#)
        await model.approve(cards, shown: model.grants.first?.digest, shownDraft: "v3")
        XCTAssertEqual(body(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/refund-card/approval").last)["draft"] as? String, "d_01")
        XCTAssertEqual(body(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/refund-card/approval").last)["shown_draft"] as? String, "v3")
        XCTAssertTrue(signer.prompts.isEmpty)
        XCTAssertTrue(sent("POST", "api.test", "/v1/me/agent-drafts/d_01/confirm").isEmpty)
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/refund-card/answer").isEmpty)
        XCTAssertEqual(model.cardNotes["refund-card"], AppModel.alreadyApproved)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A card out of date is read again, in tafs cloud's words, and nothing is signed or told;
    /// a Face ID the owner doesn't give reports nothing, and the card says so.
    func testAnOutOfDateCardIsReadAgainAndAnUnconfirmedSignatureReportsNothing() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[],"working":null}"#)
        await model.loadSetup()
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "pending"))]}"#)
        await model.refreshConnections()
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/connect-stripe/approval"] = (200, #"{"outcome":"read_again","note":"What you're asked to approve changed since it was shown. Nothing was approved. Read it again, then approve."}"#)
        StubProtocol.sent = []
        let card = try SetupTests.component(#"{"type":"approval","id":"connect-stripe","grant":"g_01"}"#)
        await model.approve(card, shown: "old", shownDraft: nil)
        XCTAssertTrue(signer.prompts.isEmpty)
        XCTAssertTrue(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/approve").isEmpty)
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/connect-stripe/answer").isEmpty)
        XCTAssertEqual(model.cardNotes["connect-stripe"], "What you're asked to approve changed since it was shown. Nothing was approved. Read it again, then approve.")
        XCTAssertFalse(sent("GET", "planque.test", "/v1/accounts/t_01/grants").isEmpty, "the grants are read again")
        XCTAssertFalse(model.isAnswered(card))

        StubProtocol.responses["POST /v1/tafs/taf-setup/components/connect-stripe/approval"] = (200, #"{"outcome":"sign","ask":{"id":"ask_1","step":"connect","message":"tafs.connect.v1|t_01|g_01|\#(PlanqueTests.digest)","reason":"Connect Stripe to Refunds","planque":{"grant":"g_01","body":{"digest":"\#(PlanqueTests.digest)"}}}}"#)
        signer.refuse = true
        StubProtocol.sent = []
        await model.approve(card, shown: model.grants.first?.digest, shownDraft: nil)
        XCTAssertTrue(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/approve").isEmpty)
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/connect-stripe/approval/ask_1").isEmpty, "nothing reported: nothing was signed")
        XCTAssertNotNil(model.cardNotes["connect-stripe"])
        XCTAssertNil(model.connecting)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// The phone signs only the message this card implies, rebuilt from what it holds: an ask for
    /// another grant, another account, another draft, another digest or another kind of message
    /// is refused before any Face ID, and nothing is reported.
    func testAMessageThatIsntThisCardsIsRefusedBeforeAnyPrompt() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[],"working":null}"#)
        await model.loadSetup()
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "pending"))]}"#)
        await model.refreshConnections()
        let d = PlanqueTests.digest
        let asks = [
            #"{"outcome":"sign","ask":{"id":"ask_1","step":"connect","message":"tafs.connect.v1|t_01|g_02|\#(d)","reason":"Connect","planque":{"grant":"g_02","body":{"digest":"\#(d)"}}}}"#,
            #"{"outcome":"sign","ask":{"id":"ask_1","step":"connect","message":"tafs.connect.v1|t_02|g_01|\#(d)","reason":"Connect","planque":{"grant":"g_01","body":{"digest":"\#(d)"}}}}"#,
            #"{"outcome":"sign","ask":{"id":"ask_1","step":"connect","message":"tafs.resume.v1|t_01|g_01|\#(d)","reason":"Connect","planque":{"grant":"g_01","body":{"digest":"\#(d)"}}}}"#,
            // The body and the message agree on a digest, but not the one the person was shown.
            #"{"outcome":"sign","ask":{"id":"ask_1","step":"connect","message":"tafs.connect.v1|t_01|g_01|0000","reason":"Connect","planque":{"grant":"g_01","body":{"digest":"0000"}}}}"#,
            // The digest shown, but a body that isn't the one the phone builds from what it showed: KIFF's
            // words for a profile the card never showed, or a field added.
            #"{"outcome":"sign","ask":{"id":"ask_1","step":"connect","message":"tafs.connect.v1|t_01|g_01|\#(d)","reason":"Connect","planque":{"grant":"g_01","body":{"digest":"\#(d)","kiff_profile":{"profile_sha256":"ab","words_sha256":"cd"}}}}}"#,
            #"{"outcome":"sign","ask":{"id":"ask_1","step":"connect","message":"tafs.connect.v1|t_01|g_01|\#(d)","reason":"Connect","planque":{"grant":"g_01","body":{"digest":"\#(d)","scopes":"all"}}}}"#,
            #"{"outcome":"sign","ask":{"id":"ask_1","step":"cards","message":"tafs.cards.v1|t_01|d_09|v3","reason":"Give","kiff":{"draft":"d_09","version":"v3"}}}"#,
            #"{"outcome":"sign","ask":{"id":"ask_1","step":"cards","message":"tafs.cards.v1|t_01|d_01|v3","reason":"Give","kiff":{"draft":"d_01","version":"v3"}}}"#,
        ]
        let card = try SetupTests.component(#"{"type":"approval","id":"connect-stripe","grant":"g_01"}"#)
        for ask in asks {
            StubProtocol.responses["POST /v1/tafs/taf-setup/components/connect-stripe/approval"] = (200, ask)
            StubProtocol.sent = []
            await model.approve(card, shown: model.grants.first?.digest, shownDraft: nil)
            XCTAssertTrue(signer.prompts.isEmpty, ask)
            XCTAssertTrue(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_01/approve").isEmpty, ask)
            XCTAssertTrue(sent("POST", "api.test", "/v1/me/agent-drafts/d_09/confirm").isEmpty, ask)
            XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/connect-stripe/approval/ask_1").isEmpty, ask)
            XCTAssertEqual(model.cardNotes["connect-stripe"], AppModel.askNotThisCards, ask)
            XCTAssertNil(model.connecting)
        }
        // A Cards ask at a version other than the one shown (v3), on a card that names the draft.
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "connected"))]}"#)
        await model.refreshConnections()
        let withDraft = try SetupTests.component(#"{"type":"approval","id":"refund-card","grant":"g_01","draft":"d_01"}"#)
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/refund-card/approval"] = (200, #"{"outcome":"sign","ask":{"id":"ask_1","step":"cards","message":"tafs.cards.v1|t_01|d_01|v4","reason":"Give","kiff":{"draft":"d_01","version":"v4"}}}"#)
        StubProtocol.sent = []
        await model.approve(withDraft, shown: model.grants.first?.digest, shownDraft: "v3")
        XCTAssertTrue(signer.prompts.isEmpty)
        XCTAssertTrue(sent("POST", "api.test", "/v1/me/agent-drafts/d_01/confirm").isEmpty)
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/refund-card/approval/ask_1").isEmpty)
        XCTAssertEqual(model.cardNotes["refund-card"], AppModel.askNotThisCards)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// The expected message is rebuilt from the card and the account, never taken from the ask.
    func testTheExpectedMessageIsRebuiltFromTheCardAndTheAccount() throws {
        let card = try SetupTests.component(#"{"type":"approval","id":"a1","grant":"g_01"}"#)
        let withDraft = try SetupTests.component(#"{"type":"approval","id":"a1","grant":"g_01","draft":"d_01"}"#)
        let connect = try KIFFClient.decoder.decode(TafsCloud.ApprovalDecision.Ask.self, from: Data(#"{"id":"ask_1","step":"connect","message":"x","reason":"r","planque":{"grant":"g_01","body":{"digest":"d1"}}}"#.utf8))
        XCTAssertEqual(AppModel.expectedApprovalMessage(connect, component: card, tenant: "t_01", shownDigest: "d1", shownDraft: nil), "tafs.connect.v1|t_01|g_01|d1")
        // The digest is the one shown, never the ask's; nothing shown, nothing signed.
        XCTAssertNil(AppModel.expectedApprovalMessage(connect, component: card, tenant: "t_01", shownDigest: "d2", shownDraft: nil))
        XCTAssertNil(AppModel.expectedApprovalMessage(connect, component: card, tenant: "t_01", shownDigest: nil, shownDraft: nil))
        let cards = try KIFFClient.decoder.decode(TafsCloud.ApprovalDecision.Ask.self, from: Data(#"{"id":"ask_1","step":"cards","message":"x","reason":"r","kiff":{"draft":"d_01","version":"v3"}}"#.utf8))
        XCTAssertEqual(AppModel.expectedApprovalMessage(cards, component: withDraft, tenant: "t_01", shownDigest: nil, shownDraft: "v3"), "tafs.cards.v1|t_01|d_01|v3")
        XCTAssertNil(AppModel.expectedApprovalMessage(cards, component: withDraft, tenant: "t_01", shownDigest: nil, shownDraft: "v2"))
        XCTAssertNil(AppModel.expectedApprovalMessage(cards, component: withDraft, tenant: "t_01", shownDigest: nil, shownDraft: nil))
        XCTAssertNil(AppModel.expectedApprovalMessage(cards, component: card, tenant: "t_01", shownDigest: nil, shownDraft: "v3"))
        let other = try KIFFClient.decoder.decode(TafsCloud.ApprovalDecision.Ask.self, from: Data(#"{"id":"ask_1","step":"resume","message":"x","reason":"r"}"#.utf8))
        XCTAssertNil(AppModel.expectedApprovalMessage(other, component: card, tenant: "t_01", shownDigest: "d1", shownDraft: nil))
    }

    /// An answer the app can't read leaves its card unanswered, never the card out.
    func testAnUnreadableAnswerKeepsTheCard() throws {
        let json = #"{"at":"2026-10-17T10:00:06.000Z","session":"s1","run":"r1","component":{"type":"result","id":"done","text":"Done."},"answer":{"outcome":"set up"}}"#
        let shown = try KIFFClient.decoder.decode(TafsCloud.Shown.self, from: Data(json.utf8))
        XCTAssertEqual(shown.component.id, "done")
        XCTAssertNil(shown.answer?.outcome)
    }

    /// Stop cancels the run of the thread's session.
    func testStopNamesTheSession() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[{"at":"2026-10-17T10:00:00.000Z","from":"owner","kind":"message","text":"hi","session":"s9"}],"components":[]}"#)
        StubProtocol.responses["POST /v1/tafs/taf-setup/stop"] = (200, #"{"stopped":true,"run":"r9","status":"CANCELLED"}"#)
        await model.loadSetup()
        await model.stopSetup()
        XCTAssertEqual(body(sent("POST", "cloud.test", "/v1/tafs/taf-setup/stop").first) as? [String: String], ["session": "s9"])
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A message that isn't sent stays in the thread, marked not sent with why, and Retry
    /// sends it (#58 B1). An answer's card can be answered again until it's sent.
    func testAMessageThatIsntSentStaysWithRetry() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        await model.loadSetup()
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages/stream"] = (429, #"{"error":"that's 10 messages in 10 minutes"}"#)
        await model.sendSetup("Use the test account")
        XCTAssertEqual(model.setupUnsent.map(\.text), ["Use the test account"])
        XCTAssertEqual(model.setupUnsent.first?.why, "that's 10 messages in 10 minutes")
        XCTAssertFalse(model.setupThread.messages.contains { $0.session == "pending" })
        XCTAssertNil(model.setupError, "the message says it, not a line under the thread")

        // Retry, with tafs cloud taking it: sent once.
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages/stream"] = nil
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages"] = (200, #"{"session":"s1","new_session":false}"#)
        StubProtocol.sent = []
        await model.retrySetup(try XCTUnwrap(model.setupUnsent.first))
        XCTAssertTrue(model.setupUnsent.isEmpty)
        XCTAssertEqual(sent("POST", "cloud.test", "/v1/tafs/taf-setup/messages").map { body($0)["text"] as? String }, ["Use the test account"])

        // Deleting one that isn't sent drops it.
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages"] = (503, #"{"error":"down"}"#)
        await model.sendSetup("later")
        model.discardUnsent(try XCTUnwrap(model.setupUnsent.first))
        XCTAssertTrue(model.setupUnsent.isEmpty)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Coach's message carries one id (`client_message_id`): on a stream cut before its answer, on the
    /// plain send that takes its place, and on Retry once it wasn't sent, so Coach acts on it once.
    /// An improvement's first message goes through `/improve`, with none.
    func testCoachsMessageCarriesOneIdThroughTheFallbackAndRetry() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        await model.loadSetup()
        func id(_ r: URLRequest?) -> String? { body(r)["client_message_id"] as? String }
        StubProtocol.dropped["POST /v1/tafs/taf-setup/messages/stream"] = [.networkConnectionLost]
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages"] = (503, #"{"error":"down"}"#)
        StubProtocol.sent = []
        await model.sendSetup("Use the test account")
        let first = try XCTUnwrap(id(sent("POST", "cloud.test", "/v1/tafs/taf-setup/messages").first))
        XCTAssertNotNil(UUID(uuidString: first))
        XCTAssertEqual(first, first.lowercased())
        XCTAssertEqual(sent("POST", "cloud.test", "/v1/tafs/taf-setup/messages/stream").map(id), [first], "the stream and the plain send: one id")
        XCTAssertEqual(model.setupUnsent.map(\.text), ["Use the test account"])

        StubProtocol.responses["POST /v1/tafs/taf-setup/messages"] = (200, #"{"session":"s1","new_session":false}"#)
        StubProtocol.sent = []
        await model.retrySetup(try XCTUnwrap(model.setupUnsent.first))
        XCTAssertTrue(model.setupUnsent.isEmpty)
        XCTAssertEqual(sent("POST", "cloud.test", "/v1/tafs/taf-setup/messages").map(id), [first], "Retry, under the same id")

        StubProtocol.sent = []
        await model.sendSetup("And the live one later")
        let next = id(sent("POST", "cloud.test", "/v1/tafs/taf-setup/messages").last)
        XCTAssertNotNil(next.flatMap(UUID.init(uuidString:)))
        XCTAssertNotEqual(next, first, "another message, another id")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Edit takes a message that wasn't sent out of Setup's thread and gives its words back
    /// for the composer (kiff/tafs#476); a second Edit finds nothing.
    func testEditGivesBackTheWordsOfAMessageThatIsntSent() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        await model.loadSetup()
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages/stream"] = (429, #"{"error":"that's 10 messages in 10 minutes"}"#)
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages"] = (503, #"{"error":"down"}"#)
        await model.sendSetup("Use the test account")
        let unsent = try XCTUnwrap(model.setupUnsent.first)
        XCTAssertEqual(model.editUnsent(unsent), "Use the test account")
        XCTAssertNil(model.editUnsent(unsent))
        XCTAssertTrue(model.setupUnsent.isEmpty)
        XCTAssertEqual(UnsentBubble.notSent, "Not sent")
        XCTAssertEqual([UnsentBubble.retryWord, UnsentBubble.editWord], ["Retry", "Edit"])
        Keychain.delete(AppModel.planqueAccount)
    }

    /// An answer written as a message that wasn't sent quiets its card by the card's `ref` while
    /// it's retried, never by its bare id: a later card under the same id in the next
    /// conversation isn't quieted by it. Discarding it lets the card be answered again
    /// (kiff/tafs#387).
    func testAnUnsentAnswerIsTheCardsByItsRef() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        let card = #"{"type":"confirm","id":"which","text":"Which account?","options":[{"value":"live","label":"Live"}]}"#
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[{"at":"2026-10-31T10:00:00.000Z","session":"s1","run":"r1","seq":1,"key":"k1","component":\#(card)}]}"#)
        await model.loadSetup()
        let which = try XCTUnwrap(model.setupThread.components.first?.component)

        StubProtocol.responses["POST /v1/tafs/taf-setup/messages/stream"] = (429, #"{"error":"that's 10 messages in 10 minutes"}"#)
        await model.sendSetup("[confirm which] live")
        let unsent = try XCTUnwrap(model.setupUnsent.first)
        XCTAssertFalse(model.isAnswered(which), "not sent: the card can be answered")

        // Retried and not taken again: the card can still be answered.
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages/stream"] = nil
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages"] = (503, #"{"error":"down"}"#)
        await model.retrySetup(unsent)
        XCTAssertFalse(model.isAnswered(which))
        XCTAssertFalse(model.answered.contains("which"), "never keyed by the bare id")

        // Discarded: the card is answerable, and nothing is left keyed by it.
        model.discardUnsent(try XCTUnwrap(model.setupUnsent.first))
        XCTAssertFalse(model.isAnswered(which))
        XCTAssertTrue(model.answered.isEmpty)

        // Sent on a retry: the card goes quiet by its key alone.
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages/stream"] = (429, #"{"error":"that's 10 messages in 10 minutes"}"#)
        await model.sendSetup("[confirm which] live")
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages/stream"] = nil
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages"] = (200, #"{"session":"s1","new_session":false}"#)
        await model.retrySetup(try XCTUnwrap(model.setupUnsent.first))
        XCTAssertTrue(model.isAnswered(which))
        XCTAssertEqual(model.answered, ["k1"])
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Retry never loses the message: one that can't join the queue (too long with it)
    /// stays where it was. An answer sent from its card drops the earlier one that
    /// wasn't sent, and a Retry of an answer the card has since had sends nothing.
    func testRetryKeepsTheMessageAndAnswersOnce() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        await model.loadSetup()
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages/stream"] = (429, #"{"error":"that's 10 messages in 10 minutes"}"#)
        let short = String(repeating: "x", count: 100)
        await model.sendSetup(short)
        XCTAssertEqual(model.setupUnsent.map(\.text), [short])

        // Setup at work, and tafs cloud already holds as much as it takes (409 held_full): the
        // retry isn't taken, and the message stays where it was.
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[],"working":{"session":"s1","run":"r1"}}"#)
        await model.loadSetupThread()
        StubProtocol.responses["POST /v1/tafs/taf-setup/steer"] = (409, #"{"error":"Up to 10 messages, 2,000 characters in all, can wait for the taf. Send this once it's done.","code":"held_full"}"#)
        await model.retrySetup(try XCTUnwrap(model.setupUnsent.first))
        XCTAssertEqual(model.setupUnsent.map(\.text), [short], "still there, not lost")
        XCTAssertEqual(model.setupError, "Up to 10 messages, 2,000 characters in all, can wait for the taf. Send this once it's done.")
        model.discardUnsent(try XCTUnwrap(model.setupUnsent.first))

        Keychain.delete(AppModel.planqueAccount)
    }

    /// A card's answer that doesn't go stays on the card, in the app's words, and the card can
    /// be answered again; one tafs cloud says the card no longer waits for (409) reads the thread
    /// again. Neither becomes a message, and an answer the thread already has isn't sent again.
    func testACardsAnswerThatDoesntGoStaysOnTheCard() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[],"working":null}"#)
        await model.loadSetup()
        let which = try SetupTests.component(#"{"type":"confirm","id":"which","text":"Which?","options":[{"value":"test","label":"Test"},{"value":"live","label":"Live"}]}"#)

        StubProtocol.responses["POST /v1/tafs/taf-setup/components/which/answer"] = (503, #"{"error":"agents is down"}"#)
        await model.answer(which, "live")
        XCTAssertFalse(model.isAnswered(which), "the card can be answered again")
        XCTAssertEqual(model.cardNotes["which"], "Your answer didn't reach Coach. Tap it again.")
        XCTAssertTrue(model.setupUnsent.isEmpty, "never a message")
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs/taf-setup/messages").isEmpty)

        StubProtocol.responses["POST /v1/tafs/taf-setup/components/which/answer"] = (200, #"{"session":"s1","run":"r1","status":"RUNNING"}"#)
        StubProtocol.sent = []
        await model.answer(which, "test")
        XCTAssertNil(model.cardNotes["which"])
        XCTAssertEqual(body(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/which/answer").last)["answer"] as? String, "test")

        // The card stopped waiting meanwhile: the thread is read again, nothing is kept.
        let signIn = try SetupTests.component(#"{"type":"sign_in","id":"in","service":"mcp.stripe.com","grant":"g_01"}"#)
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/in/answer"] = (409, #"{"error":"the card doesn't wait for an answer any more: read the conversation"}"#)
        StubProtocol.sent = []
        await model.answer(signIn, "not now")
        XCTAssertFalse(model.isAnswered(signIn))
        XCTAssertFalse(sent("GET", "cloud.test", "/v1/tafs/taf-setup/conversation").isEmpty, "the thread read again")

        // Refused with tafs cloud's words, for any reason it words: those words, on the card, never a line of ours. A Start
        // with no plan, then on a device that only views (with no plan, a tap on Start said nothing).
        let start = try SetupTests.component(#"{"type":"confirm","id":"go","text":"Version 1.","options":[{"value":"start:abc","label":"Start"},{"value":"later","label":"Not now"}]}"#)
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/go/answer"] = (409, #"{"error":"no_plan","code":"no_plan","words":"Choose a plan to start it."}"#)
        await model.answer(start, "start:abc")
        XCTAssertEqual(model.cardNotes["go"], "Choose a plan to start it.")
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/go/answer"] = (403, #"{"error":"view_only","code":"view_only","words":"This device can only view. Start it on your phone."}"#)
        await model.answer(start, "start:abc")
        XCTAssertEqual(model.cardNotes["go"], "This device can only view. Start it on your phone.")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A card's recorded answer draws it as answered (kiff/agents' words), whatever this phone
    /// sent: a confirm by its option, an approval, a sign-in's "not now", questions by their words.
    func testARecordedAnswerDrawsTheCard() throws {
        let confirm = try SetupTests.component(#"{"type":"confirm","id":"which","text":"Which?","options":[{"value":"test","label":"Test mode"},{"value":"live","label":"Live"}]}"#)
        XCTAssertEqual(SetupThread.answer(TafsCloud.CardAnswer(words: "Test mode"), to: confirm)?.text, "test")
        let approval = try SetupTests.component(#"{"type":"approval","id":"a","grant":"g_01"}"#)
        XCTAssertEqual(SetupThread.answer(TafsCloud.CardAnswer(words: "Approved"), to: approval)?.text, "approved")
        XCTAssertEqual(SetupThread.answer(TafsCloud.CardAnswer(words: "Declined"), to: approval)?.text, "declined")
        let failed = SetupThread.answer(TafsCloud.CardAnswer(words: "Approve · it didn't go through: the grant expired"), to: approval)
        XCTAssertEqual(failed?.failed, true)
        // Why it failed, as tafs cloud recorded it, is Coach's: the card says only that it didn't go through.
        XCTAssertNil(failed?.why)
        let signIn = try SetupTests.component(#"{"type":"sign_in","id":"in","service":"mcp.stripe.com","grant":"g_01"}"#)
        XCTAssertEqual(SetupThread.answer(TafsCloud.CardAnswer(words: "Not now"), to: signIn)?.text, "not now")
        let questions = try SetupTests.component(#"{"type":"questions","id":"q","questions":[]}"#)
        XCTAssertEqual(SetupThread.answer(TafsCloud.CardAnswer(words: "Test mode · Monday"), to: questions)?.words, "Test mode · Monday")
        XCTAssertNil(SetupThread.answer(TafsCloud.CardAnswer(state: "no_answer"), to: confirm), "it stopped waiting: not answered")
    }

    /// What the owner writes while Coach works goes to its run once, with `hold`, as a taf's
    /// chat and Android do (docs/chat.md): the run reads it at its next step, or tafs cloud
    /// holds it and sends it once Coach is done. The app sends nothing itself, and shows what a
    /// stopped run never read as not sent, with tafs cloud's why.
    func testWhatsWrittenWhileCoachWorksGoesToItsRunWithHold() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[],"working":{"session":"s1","run":"r1"}}"#)
        await model.loadSetup()
        XCTAssertTrue(model.setupThinking)
        XCTAssertEqual(model.setupThread.workingRun, "r1")
        StubProtocol.sent = []

        // The run takes it: shown at once, as it reads it at its next step.
        StubProtocol.responses["POST /v1/tafs/taf-setup/steer"] = (200, #"{"run":"r1","status":"RUNNING"}"#)
        let first = await model.submitSetup("Use the test account")
        XCTAssertTrue(first)
        let steer = try XCTUnwrap(sent("POST", "cloud.test", "/v1/tafs/taf-setup/steer").first)
        XCTAssertEqual(body(steer)["run"] as? String, "r1")
        XCTAssertEqual(body(steer)["hold"] as? Bool, true)
        XCTAssertEqual(model.setupThread.steering?.untaken.map(\.text), ["Use the test account"])

        // It doesn't: tafs cloud holds it, shown as waiting; a second joins it, as tafs cloud says.
        StubProtocol.responses["POST /v1/tafs/taf-setup/steer"] = (202, #"{"held":{"text":"and refunds under 50","at":"2026-10-18T09:00:02.000Z"}}"#)
        let second = await model.submitSetup("and refunds under 50")
        XCTAssertTrue(second)
        XCTAssertEqual(model.setupQueued, "and refunds under 50")
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs/taf-setup/messages").isEmpty, "nothing sent by the app")
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs/taf-setup/messages/stream").isEmpty)

        // Coach is done: tafs cloud sent it; the app sends nothing itself.
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[],"working":null}"#)
        await model.loadSetupThread()
        XCTAssertNil(model.setupQueued)
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs/taf-setup/messages").isEmpty)

        // Stopped: what it never read shows once as not sent, with tafs cloud's why.
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, """
        {"messages":[],"components":[],"working":null,"steering":{"run":"r2","status":"CANCELLED","untaken":[],"not_sent":[{"text":"never mind","at":"2026-10-18T09:00:05.000Z","why":"You stopped it before it read this."}]}}
        """)
        await model.loadSetupThread()
        await model.loadSetupThread()
        XCTAssertEqual(model.setupUnsent.map(\.text), ["never mind"], "shown once")
        XCTAssertEqual(model.setupUnsent.first?.why, "You stopped it before it read this.")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Coach's `not_sent` is remembered as handled only when Retry, Edit or Delete takes it,
    /// never when it's shown: a restart before that shows it again, and after Retry it doesn't.
    func testCoachsNotSentComesBackAfterARestartUntilRetryTakesIt() async throws {
        let suite = "tafs.tests.settled.\(UUID().uuidString)"
        let remembered = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { remembered.removePersistentDomain(forName: suite) }
        let thread = """
        {"messages":[],"components":[],"working":null,"steering":{"run":"r2","status":"CANCELLED","untaken":[],"not_sent":[{"text":"never mind","at":"2026-10-18T09:00:05.000Z","why":"You stopped it before it read this."}]}}
        """
        func launch() async -> AppModel {
            let model = await self.model(signer: FaceIDSigner(), remembered: remembered)
            model.planqueSetUp(for: "t_01")
            StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
            StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, thread)
            await model.loadSetup()
            await model.loadSetupThread()
            return model
        }
        var model = await launch()
        XCTAssertEqual(model.setupUnsent.map(\.text), ["never mind"])
        XCTAssertNil(remembered.stringArray(forKey: AppModel.settledKey), "shown is not handled")

        // Restarted before Retry or Edit: the owner's words are back.
        model = await launch()
        XCTAssertEqual(model.setupUnsent.map(\.text), ["never mind"], "back after a restart")

        // Retry takes it: after a restart it isn't back, and a second Retry has nothing to resend.
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages"] = (200, #"{"session":"s3","new_session":false}"#)
        let shown = try XCTUnwrap(model.setupUnsent.first)
        await model.retrySetup(shown)
        XCTAssertTrue(model.setupUnsent.isEmpty)
        XCTAssertEqual(remembered.stringArray(forKey: AppModel.settledKey)?.count, 1)
        model = await launch()
        XCTAssertTrue(model.setupUnsent.isEmpty, "taken by Retry, so not back")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Phones 2: a run of Coach's that ended without an answer (`failed`, tafs cloud's own answer in
    /// contracts/conversation-failed.json) is Coach's chat's last line, in tafs cloud's words, by a taf's chat's rules: no
    /// words, a chat with nothing in it, or a later read with none is no line; a run this chat followed live and saw fail
    /// already has its own line with Retry, so the thread's for that run isn't added, while another run's still is.
    func testCoachsRunThatEndedWithoutAnAnswerIsItsChatsLastLine() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        // The thread as read, whichever chat the read names.
        func thread(_ json: String) {
            StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, json)
            StubProtocol.responses["GET /v1/tafs/taf-setup/conversation/s1"] = (200, json)
            StubProtocol.responses["GET /v1/tafs/taf-setup/conversation/sess1"] = (200, json)
        }
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("contracts/conversation-failed.json")
        let root = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
        let answer = String(decoding: try JSONSerialization.data(withJSONObject: try XCTUnwrap(root["answer"])), as: UTF8.self)
        let words = try XCTUnwrap(((root["answer"] as? [String: Any])?["failed"] as? [String: Any])?["words"] as? String)
        thread(answer)
        await model.loadSetup()
        XCTAssertNil(model.setupError)
        XCTAssertEqual(model.setupThread.failed, TafsCloud.RunFailed(run: "run2", words: words, retry: true, retryLabel: "Try again"))
        let line = try XCTUnwrap(model.setupRunFailedLine)
        XCTAssertEqual(line.from, .taf)
        XCTAssertEqual(line.text, words, "tafs cloud's words, as they are")
        XCTAssertTrue(model.setupThread.items.allSatisfy { $0.at < line.at }, "last, after everything else")

        // Words with nothing in them are no line; a failed of another shape leaves the thread read, with none.
        thread(#"{"messages":[{"at":"2026-10-16T12:00:00.000Z","from":"owner","kind":"message","text":"Hi","session":"s1"}],"components":[],"failed":{"run":"r2","code":"ai_unavailable","words":"  "}}"#)
        await model.loadSetupThread()
        XCTAssertNil(model.setupThread.failed)
        XCTAssertNil(model.setupRunFailedLine)
        thread(#"{"messages":[{"at":"2026-10-16T12:00:00.000Z","from":"owner","kind":"message","text":"Hi","session":"s1"}],"components":[],"failed":{"run":7,"words":["x"]}}"#)
        await model.loadSetupThread()
        XCTAssertNil(model.setupError)
        XCTAssertEqual(model.setupThread.messages.count, 1)
        XCTAssertNil(model.setupRunFailedLine)

        // A chat with nothing in it yet shows none.
        thread(#"{"messages":[],"components":[],"failed":{"run":"r2","words":"Our AI provider isn't serving us right now."}}"#)
        await model.loadSetupThread()
        XCTAssertNotNil(model.setupThread.failed)
        XCTAssertNil(model.setupRunFailedLine)

        // A run followed live that ended ERROR has its own line, with Retry: the thread's for that run isn't added.
        let failedR2 = #"{"messages":[{"at":"2026-10-16T12:00:00.000Z","from":"owner","kind":"message","text":"Connect my Stripe","session":"s1"}],"components":[],"failed":{"run":"r2","words":"Our AI provider isn't serving us right now."}}"#
        thread(failedR2)
        model.streamOpener = { _, _ in
            AsyncThrowingStream { c in
                c.yield(.session("s1", newSession: false, run: "r2"))
                c.yield(.end(status: "ERROR", stop: "error"))
                c.finish()
            }
        }
        let delivered = await model.sendSetup("Connect my Stripe")
        XCTAssertTrue(delivered)
        await model.setupStream?.value
        XCTAssertEqual(model.setupEnded, .failed(retry: "Connect my Stripe"))
        XCTAssertEqual(model.setupThread.failed?.run, "r2")
        XCTAssertNil(model.setupRunFailedLine, "one refused line per run")
        // That one line says tafs cloud's words for the run, from the thread, never only "stopped part-way".
        XCTAssertEqual(model.setupFailedLine, "Our AI provider isn't serving us right now.")

        // Another run's failure, read later, is still said.
        thread(failedR2.replacingOccurrences(of: #""run":"r2""#, with: #""run":"r3""#))
        await model.loadSetupThread()
        XCTAssertEqual(model.setupRunFailedLine?.text, "Our AI provider isn't serving us right now.")

        // A later read with none clears it.
        thread(#"{"messages":[{"at":"2026-10-16T12:00:00.000Z","from":"owner","kind":"message","text":"Connect my Stripe","session":"s1"}],"components":[]}"#)
        await model.loadSetupThread()
        XCTAssertNil(model.setupThread.failed)
        XCTAssertNil(model.setupRunFailedLine)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A Coach run followed live that stopped at a daily AI limit says so in tafs cloud's words from the stream's end (its
    /// code and words), and when it goes on, not a vague "stopped part-way". With no words from tafs cloud, the app's own
    /// line; a new message, or a stop, takes the words away.
    func testCoachsLiveRunThatStoppedAtADailyLimitSaysSo() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        let read = #"{"messages":[{"at":"2026-11-26T17:47:00.000Z","from":"owner","kind":"message","text":"Connect my Stripe","session":"s1"}],"components":[]}"#
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, read)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation/s1"] = (200, read)
        await model.loadSetup()
        let limit = "This account has reached today's AI limit, so this stopped and used none of your credits. It goes on at 01:00."
        var ending: (String?, String?) = ("ai_limit_account", limit)
        model.streamOpener = { _, _ in
            let (code, words) = ending
            return AsyncThrowingStream { c in
                c.yield(.session("s1", newSession: false, run: "r9"))
                c.yield(.end(status: "ERROR", stop: "error", code: code, words: words))
                c.finish()
            }
        }
        _ = await model.sendSetup("Connect my Stripe")
        await model.setupStream?.value
        XCTAssertEqual(model.setupEnded, .failed(retry: "Connect my Stripe"))
        XCTAssertEqual(model.setupFailedLine, limit, "tafs cloud's words for the limit, as they are")
        XCTAssertNil(model.setupRetryLabel, "no word from tafs cloud that sending again is safe: no Try again")

        // tafs cloud sent no words for why: the app's own line.
        ending = ("", nil)
        _ = await model.sendSetup("Connect my Stripe")
        await model.setupStream?.value
        XCTAssertEqual(model.setupFailedLine, Words.Coach.stoppedPartWayBeforeFinished)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// The stream's `end` carries `retry` (the thread's `failed.retry` rule): false hides Try again at once, even where an
    /// older read of the thread said the run was safe to send again; absent, the thread decides. And the end's `retry` is
    /// read from tafs cloud's event as it's sent.
    func testCoachsTryAgainFollowsTheStreamEndsRetry() async throws {
        XCTAssertEqual(TafsCloud.streamEvent("end", data: Data(#"{"status":"ERROR","stop":"error","code":"ai_limit_account","words":"Limit.","retry":false}"#.utf8)),
                       .end(status: "ERROR", stop: "error", code: "ai_limit_account", words: "Limit.", retry: false))
        XCTAssertEqual(TafsCloud.streamEvent("end", data: Data(#"{"status":"ERROR","stop":"error"}"#.utf8)),
                       .end(status: "ERROR", stop: "error"), "an end with no retry leaves it to the thread")

        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        // The thread says run r9 is safe to send again.
        let read = #"{"messages":[{"at":"2026-11-26T17:47:00.000Z","from":"owner","kind":"message","text":"Connect my Stripe","session":"s1"}],"components":[],"failed":{"run":"r9","words":"It stopped.","retry":true,"retry_label":"Try again"}}"#
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, read)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation/s1"] = (200, read)
        await model.loadSetup()
        var retry: Bool? = false
        model.streamOpener = { _, _ in
            let r = retry
            return AsyncThrowingStream { c in
                c.yield(.session("s1", newSession: false, run: "r9"))
                c.yield(.end(status: "ERROR", stop: "error", code: "ai_limit_account", words: "Limit.", retry: r))
                c.finish()
            }
        }
        _ = await model.sendSetup("Connect my Stripe")
        await model.setupStream?.value
        XCTAssertNil(model.setupRetryLabel, "the end said retry false: no Try again, whatever the thread says")

        retry = nil
        _ = await model.sendSetup("Connect my Stripe")
        await model.setupStream?.value
        XCTAssertEqual(model.setupRetryLabel, "Try again", "no word on the end: the thread's retry for that run")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A run that fails says so, and offers Retry, which sends its message again, only where tafs cloud's thread says it's
    /// safe (`failed.retry`); with no such word there's no Retry and nothing is sent. A stopped run is marked stopped
    /// (#58 B1, B8).
    func testARunThatFailsOffersRetryOnlyWhereTafsCloudSaysItsSafe() async throws {
        final class Sent { var texts: [String] = [] }
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        await model.loadSetup()
        let sent = Sent()
        var ending = "ERROR"
        model.streamOpener = { _, text in
            sent.texts.append(text)
            let status = ending
            return AsyncThrowingStream { c in
                c.yield(.session("s1", newSession: true))
                c.yield(.text("Connecting "))
                c.yield(.end(status: status, stop: status.lowercased()))
                c.finish()
            }
        }
        let delivered = await model.sendSetup("Connect my Stripe")
        XCTAssertTrue(delivered)
        await model.setupStream?.value
        XCTAssertEqual(model.setupEnded, .failed(retry: "Connect my Stripe"))
        XCTAssertFalse(model.setupThinking, "the run is over")

        // No word from tafs cloud on it: no Retry, and nothing is sent.
        XCTAssertNil(model.setupRetryLabel)
        await model.retrySetupRun()
        await model.setupStream?.value
        XCTAssertEqual(sent.texts, ["Connect my Stripe"])

        // tafs cloud's thread says nothing it did acted (contracts/conversation-failed.json): Retry, in its words.
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("contracts/conversation-failed.json")
        let root = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
        let answer = String(decoding: try JSONSerialization.data(withJSONObject: try XCTUnwrap(root["answer"])), as: UTF8.self)
        // The thread is read again when a run's stream ends, whichever chat the read names: this run's says Retry is safe.
        for path in ["conversation", "conversation/s1", "conversation/sess1"] {
            StubProtocol.responses["GET /v1/tafs/taf-setup/" + path] = (200, answer)
        }
        _ = await model.sendSetup("Connect my Stripe")
        await model.setupStream?.value
        XCTAssertEqual(model.setupEnded, .failed(retry: "Connect my Stripe"))
        XCTAssertEqual(model.setupRetryLabel, "Try again")
        await model.retrySetupRun()
        await model.setupStream?.value
        XCTAssertEqual(sent.texts, ["Connect my Stripe", "Connect my Stripe", "Connect my Stripe"])

        ending = "CANCELLED"
        await model.sendSetup("again")
        await model.setupStream?.value
        XCTAssertEqual(model.setupEnded, .stopped)

        ending = "COMPLETED"
        await model.sendSetup("thanks")
        await model.setupStream?.value
        XCTAssertNil(model.setupEnded)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Coach pausing on a card its person answers reads Home once, as the stream ends, so Needs
    /// you lists it while the chat is still open (the iPad walk on 2279: it came only after Coach
    /// closed, and a while later). A run that goes on and ends reads it once at its end too.
    func testCoachPausingOnACardReadsNeedsYouOnce() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        await model.loadSetup()
        var events: [TafsCloud.StreamEvent] = []
        model.streamOpener = { _, _ in
            let sending = events
            return AsyncThrowingStream { c in
                sending.forEach { c.yield($0) }
                c.finish()
            }
        }
        func homeReads() -> Int { sent("GET", "cloud.test", "/v1/home").count }

        // Paused on a question card: one read, at the stream's end.
        events = [.session("s1", newSession: true), .state("thinking"), .component, .state("waiting_for_you"),
                  .state("done"), .end(status: "PAUSED", stop: "paused")]
        var before = homeReads()
        let paused = await model.sendSetup("Connect my Stripe")
        XCTAssertTrue(paused)
        await model.setupStream?.value
        XCTAssertEqual(homeReads() - before, 1, "Needs you read once, while Coach is open")

        // Answered in the chat and gone on to the end: read once more, so the row of it goes.
        events = [.session("s1", newSession: false), .state("waiting_for_you"), .part, .state("thinking"),
                  .state("done"), .end(status: "COMPLETED", stop: "answered")]
        before = homeReads()
        let answered = await model.sendSetup("yes")
        XCTAssertTrue(answered)
        await model.setupStream?.value
        XCTAssertEqual(homeReads() - before, 1)

        // A stream that only ends PAUSED still says so.
        events = [.session("s1", newSession: false), .end(status: "PAUSED", stop: "paused")]
        before = homeReads()
        let again = await model.sendSetup("and the other one")
        XCTAssertTrue(again)
        await model.setupStream?.value
        XCTAssertEqual(homeReads() - before, 1)

        XCTAssertTrue(AppModel.stillWaitsOnYou(false, state: "waiting_for_you"))
        XCTAssertTrue(AppModel.stillWaitsOnYou(true, state: "done"), "the run's last line keeps the pause")
        XCTAssertFalse(AppModel.stillWaitsOnYou(true, state: "working"), "it went on")
        XCTAssertFalse(AppModel.stillWaitsOnYou(false, state: "done"))
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A Coach run ending reads Home again, so Needs you's "Coach is waiting…" row of it, and its
    /// badge, go (the live run on Android: the row stayed after setup completed). However the run
    /// ends, on its stream (done, stopped, failed) or seen on a read of the thread (at work, then
    /// not), Home is read once; a stream that drops with no end reads nothing.
    func testACoachRunEndingReadsHome() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        await model.loadSetup()
        var events: [TafsCloud.StreamEvent] = []
        model.streamOpener = { _, _ in
            let sending = events
            return AsyncThrowingStream { c in
                sending.forEach { c.yield($0) }
                c.finish()
            }
        }
        func homeReads() -> Int { sent("GET", "cloud.test", "/v1/home").count }

        for status in ["COMPLETED", "CANCELLED", "ERROR"] {
            events = [.session("s1", newSession: false), .state("thinking"), .end(status: status, stop: "done")]
            let before = homeReads()
            let delivered = await model.sendSetup("Finish the refunds taf")
            XCTAssertTrue(delivered)
            await model.setupStream?.value
            XCTAssertEqual(homeReads() - before, 1, "\(status): Home read once at the run's end")
        }

        events = [.session("s1", newSession: false), .state("thinking")]
        var before = homeReads()
        let dropped = await model.sendSetup("and then")
        XCTAssertTrue(dropped)
        await model.setupStream?.value
        XCTAssertEqual(homeReads() - before, 0, "no end, nothing read: the thread's next read says")
        XCTAssertTrue(AppModel.readsHomeAtEnd(ended: "COMPLETED", waitsOnYou: false))
        XCTAssertTrue(AppModel.readsHomeAtEnd(ended: nil, waitsOnYou: true))
        XCTAssertFalse(AppModel.readsHomeAtEnd(ended: nil, waitsOnYou: false))

        // Seen on a read of the thread, with no stream: at work, then not.
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[],"working":{"session":"s1","run":"r1"}}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation/s1"] = (200, #"{"messages":[],"components":[],"working":{"session":"s1","run":"r1"}}"#)
        await model.loadSetupThread()
        before = homeReads()
        await model.loadSetupThread()
        XCTAssertEqual(homeReads() - before, 0, "still at work: nothing read")
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[],"working":null}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation/s1"] = (200, #"{"messages":[],"components":[],"working":null}"#)
        await model.loadSetupThread()
        XCTAssertEqual(homeReads() - before, 1, "the run ended: Home read once")
        await model.loadSetupThread()
        XCTAssertEqual(homeReads() - before, 1, "and not again while it stays idle")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Setup shows a second approval of a grant in the turn it changes the grant: a read
    /// between the two finds the grant as it was, signed in, and that says nothing of the new
    /// card (kiff/tafs#236, item 3). It waits for the owner until the grant changes after it.
    func testASecondApprovalIsntDoneByTheGrantAsItWas() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        // Listed at 10:00:00, before the second card (10:00:05): the read before Setup's change.
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "listed", signedIn: true))]}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, """
            {"messages":[{"at":"2026-10-17T10:00:00.000Z","from":"owner","kind":"message","text":"Refunds, please","session":"s1"},
                         {"at":"2026-10-17T10:00:03.000Z","from":"owner","kind":"message","text":"[approval connect] approved, signed in","session":"s1"}],
             "components":[
              {"at":"2026-10-17T09:59:58.000Z","session":"s1","run":"r1","seq":1,"component":{"type":"approval","id":"connect","grant":"g_01"}},
              {"at":"2026-10-17T10:00:05.000Z","session":"s1","run":"r2","seq":1,"component":{"type":"approval","id":"reads","grant":"g_01"}}]}
            """)
        await model.loadSetup()
        let reads = try SetupTests.component(#"{"type":"approval","id":"reads","grant":"g_01"}"#)
        let connect = try SetupTests.component(#"{"type":"approval","id":"connect","grant":"g_01"}"#)
        XCTAssertEqual(model.setupCardState(connect), .done, "the first card's answer says so")
        XCTAssertEqual(model.setupCardState(reads), .needsYou, "signed in before it, so not its approval")
        XCTAssertEqual(model.setupWaiting?.id, "reads")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// An approval is finished only by its answer, never by planque's state alone: a grant
    /// connected after the card appeared, with no draft and no answer, still shows Approve.
    func testAConnectedGrantNeverShowsApprovedByItself() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        // Connected at 10:00:00, after the card (09:59:58), and nothing answered.
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "connected", signedIn: true))]}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, """
            {"messages":[{"at":"2026-10-17T09:59:50.000Z","from":"owner","kind":"message","text":"Add a discount tool","session":"s1"}],
             "components":[{"at":"2026-10-17T09:59:58.000Z","session":"s1","run":"r1","seq":1,"component":{"type":"approval","id":"discount","grant":"g_01"}}]}
            """)
        await model.loadSetup()
        await model.refreshConnections()
        let card = try SetupTests.component(#"{"type":"approval","id":"discount","grant":"g_01"}"#)
        XCTAssertEqual(model.grants.first?.status, "connected")
        XCTAssertEqual(model.setupCardState(card), .needsYou, "nothing was signed or answered")
        XCTAssertEqual(model.setupWaiting?.id, "discount", "its Approve button shows")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// The owner's answers read as what they chose, and each card knows where it stands:
    /// the one waiting for the owner, then declined, failed with why, or done (#58 B4, B7).
    func testCardsKnowWhereTheyStand() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "pending"))]}"#)
        func conversation(_ answers: [String]) -> String {
            let owner = answers.enumerated().map { i, text in
                #",{"at":"2026-10-17T10:00:1\#(i).000Z","from":"owner","kind":"message","text":"\#(text)","session":"s1"}"#
            }.joined()
            return """
            {"messages":[{"at":"2026-10-17T10:00:00.000Z","from":"owner","kind":"message","text":"Refunds, please","session":"s1"},
                         {"at":"2026-10-17T10:00:03.000Z","from":"taf","kind":"message","text":"Pick one, then approve.","session":"s1"}\(owner)],
             "components":[
              {"at":"2026-10-17T10:00:02.000Z","session":"s1","run":"r1","seq":2,"component":{"type":"confirm","id":"which","text":"Which?","options":[{"value":"test","label":"Test"},{"value":"live","label":"Live"}]}},
              {"at":"2026-10-17T10:00:02.000Z","session":"s1","run":"r1","seq":3,"component":{"type":"approval","id":"connect","grant":"g_01"}}]}
            """
        }
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, conversation([]))
        await model.loadSetup()
        let connect = try SetupTests.component(#"{"type":"approval","id":"connect","grant":"g_01"}"#)
        XCTAssertEqual(model.setupThread.asks.map(\.id), ["which", "connect"])
        XCTAssertEqual(model.setupWaiting?.id, "connect", "the latest card waiting")
        XCTAssertEqual(model.setupCardState(connect), .needsYou)

        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, conversation(["[confirm which] live"]))
        await model.loadSetupThread()
        XCTAssertEqual(model.setupWaiting?.id, "connect", "an approval waits though the owner wrote since")
        XCTAssertEqual(model.setupThread.ownerWords("[confirm which] live"), "Live")
        XCTAssertEqual(model.setupThread.ownerWords("[approval connect] declined"), "Decline")
        XCTAssertEqual(model.setupThread.ownerWords("[approval connect] approved, signed in"), "Approve")
        XCTAssertEqual(model.setupThread.ownerWords("[sign_in in] not now"), "Not now")
        XCTAssertEqual(model.setupThread.ownerWords("[hologram x] y"), "[hologram x] y", "not an answer to a known kind")
        XCTAssertEqual(model.setupThread.ownerWords("Refunds, please"), "Refunds, please")

        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, conversation(["[confirm which] live", "[approval connect] declined"]))
        await model.loadSetupThread()
        XCTAssertEqual(model.setupCardState(connect), .declined)
        XCTAssertNil(model.setupWaiting)

        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, conversation(["[confirm which] live", "[approval connect] failed: planque is down"]))
        await model.loadSetupThread()
        XCTAssertEqual(model.setupCardState(connect), .failed("planque is down"))
        XCTAssertEqual(model.setupThread.ownerWords("[approval connect] failed: planque is down"), "Approve · it didn't go through")

        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "connected"))]}"#)
        await model.refreshConnections()
        XCTAssertEqual(model.setupCardState(connect), .failed("planque is down"), "planque's state alone doesn't finish it; the answer does")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A second approval on a grant the app already holds (kiff/tafs#138): Setup asks to
    /// approve a read tool after the sign-in. The grant as read before is listed, which says
    /// nothing about this approval: the grant is read again, and the card waits for the owner.
    func testANewApprovalOnAKnownGrantWaitsForTheGrantReadAgain() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "listed", signedIn: true))]}"#)
        let connect = #"{"at":"2026-10-17T10:00:02.000Z","session":"s1","run":"r1","seq":2,"component":{"type":"approval","id":"connect","grant":"g_01"}}"#
        let messages = #"""
        [{"at":"2026-10-17T10:00:00.000Z","from":"owner","kind":"message","text":"Refunds, please","session":"s1"},
         {"at":"2026-10-17T10:00:05.000Z","from":"owner","kind":"message","text":"[approval connect] approved, signed in","session":"s1"}]
        """#
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":\#(messages),"components":[\#(connect)]}"#)
        await model.loadSetup()
        XCTAssertEqual(model.setupCardState(try SetupTests.component(#"{"type":"approval","id":"connect","grant":"g_01"}"#)), .done)

        // The read tool, on the same grant: planque has it waiting for the owner now.
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "pending"))]}"#)
        let read = #"{"at":"2026-10-17T10:01:00.000Z","session":"s1","run":"r2","seq":4,"component":{"type":"approval","id":"read","grant":"g_01"}}"#
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":\#(messages),"components":[\#(connect),\#(read)]}"#)
        await model.loadSetupThread()
        XCTAssertEqual(model.grants.first?.status, "pending", "the grant is read again for the new approval")
        XCTAssertEqual(model.setupCardState(try SetupTests.component(#"{"type":"approval","id":"read","grant":"g_01"}"#)), .needsYou)
        XCTAssertEqual(model.setupWaiting?.id, "read", "its Approve button shows")

        // Approved, then planque failed the grant at connect: the card says it didn't go
        // through, in planque's words for its state, though the answer reads approved; never planque's
        // `reason`, which is English, for the log.
        let answered = #"""
        [{"at":"2026-10-17T10:00:00.000Z","from":"owner","kind":"message","text":"Refunds, please","session":"s1"},
         {"at":"2026-10-17T10:00:05.000Z","from":"owner","kind":"message","text":"[approval connect] approved, signed in","session":"s1"},
         {"at":"2026-10-17T10:02:00.000Z","from":"owner","kind":"message","text":"[approval read] approved, signed in","session":"s1"}]
        """#
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":\#(answered),"components":[\#(connect),\#(read)]}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "failed", reason: "a read-only tool isn't read-only at the vendor", statusWords: "Échec"))]}"#)
        await model.loadSetupThread()
        await model.refreshConnections()
        XCTAssertEqual(model.setupCardState(try SetupTests.component(#"{"type":"approval","id":"read","grant":"g_01"}"#)), .failed("Échec"))
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "failed", reason: "a read-only tool isn't read-only at the vendor"))]}"#)
        await model.refreshConnections()
        XCTAssertEqual(model.setupCardState(try SetupTests.component(#"{"type":"approval","id":"read","grant":"g_01"}"#)), .failed(nil),
                       "with no words from planque, the card says its own line, never the reason")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A connect card whose grant planque hasn't listed yet keeps the thread read past the poll budget,
    /// so the card doesn't stay on "Reading the request…" until the chat is opened again: only while it's
    /// unanswered, its grant unread, and for its first ten minutes.
    func testACardWaitingOnItsGrantKeepsTheThreadRead() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        func at(_ ago: TimeInterval) -> String { iso.string(from: Date().addingTimeInterval(-ago)) }
        func thread(cardAgo: TimeInterval, answered: Bool = false) -> String {
            let card = #"{"at":"\#(at(cardAgo))","session":"s1","run":"r1","seq":2,"component":{"type":"approval","id":"connect","grant":"g_01"}}"#
            let answer = answered ? #",{"at":"\#(at(1))","from":"owner","kind":"message","text":"[approval connect] approved, signed in","session":"s1"}"# : ""
            return #"{"messages":[{"at":"\#(at(cardAgo + 600))","from":"owner","kind":"message","text":"Refunds, please","session":"s1"}\#(answer)],"components":[\#(card)]}"#
        }
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, thread(cardAgo: 30))
        await model.loadSetup()
        XCTAssertTrue(model.grants.isEmpty, "planque hasn't listed the grant yet")
        XCTAssertTrue(model.cardWaitsOnItsGrant)

        // planque lists it: the next read of the thread reads it, and the wait ends.
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "pending"))]}"#)
        await model.loadSetupThread()
        XCTAssertEqual(model.grants.first?.id, "g_01")
        XCTAssertFalse(model.cardWaitsOnItsGrant)

        // Not for an answered card, nor past ten minutes.
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[]}"#)
        await model.refreshConnections()
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, thread(cardAgo: 30, answered: true))
        await model.loadSetupThread()
        XCTAssertFalse(model.cardWaitsOnItsGrant, "answered")
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, thread(cardAgo: 660))
        await model.loadSetupThread()
        XCTAssertFalse(model.cardWaitsOnItsGrant, "older than ten minutes")
        // A card waiting for its answer is read past the budget, slowly, so a yes given on another device takes its buttons away;
        // never once answered.
        XCTAssertTrue(model.cardWaitsForItsAnswer, "eleven minutes old and unanswered: still read")
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, thread(cardAgo: 6 * 3600))
        await model.loadSetupThread()
        XCTAssertTrue(model.cardWaitsForItsAnswer, "hours old and unanswered: read slowly, never stopped")
        XCTAssertEqual(model.answerWaitPace, 120_000_000_000, "every two minutes past the budget")
        let modelFile = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/App/AppModel.swift"), encoding: .utf8)
        XCTAssertTrue(modelFile.contains("&& !answered.contains(shown.ref)\n                && !setupThread.replaced(c.id)"),
                      "a card Coach drew again doesn't keep the thread read")
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, thread(cardAgo: 30, answered: true))
        await model.loadSetupThread()
        XCTAssertFalse(model.cardWaitsForItsAnswer, "answered, on whichever device")

        let file = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/App/AppModel.swift"), encoding: .utf8)
        XCTAssertTrue(file.contains("guard polls < setupPollBudget || cardWaitsOnItsGrant || steered || cardWaitsForItsAnswer else { continue }"))
        XCTAssertTrue(file.contains("let onlyAnswer = polls >= setupPollBudget && !cardWaitsOnItsGrant && steeredSince == nil && cardWaitsForItsAnswer"),
                      "past the budget, a card waiting only for its answer is read at the slow pace")
        XCTAssertTrue(file.contains("if setupTaf != nil, !setupThread.components.isEmpty {\n            Task { [weak self] in\n                await self?.loadSetupThread()"),
                      "back on screen, the chat is read again")
        let view = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/Views/SetupChatView.swift"), encoding: .utf8)
        XCTAssertTrue(view.contains("Button(Words.Coach.Approval.decline) { Task { await model.declineUnlessAnswered(component) } }"),
                      "Decline reads the thread first")
        XCTAssertTrue(file.contains("func same() -> Bool { account == accountGeneration && conversation == setupConversationGeneration && (chat == nil || chat == setupChat) }"),
                      "a no goes only to the conversation and account it was pressed in")
        XCTAssertTrue(file.contains("let steered = steeredSince.map { clock().timeIntervalSince($0) < chatFollowLimit } ?? false"),
                      "a held message keeps Coach's thread read past its budget for a bounded time only")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A card whose lines change while it's shown (KIFF's draft read again at a newer version with other Cards) holds its
    /// Approve a moment and says so, as Android and Windows: never on the first read, never for the same version read again, and
    /// only that change's own end lifts the hold.
    func testACardWhoseLinesChangeWhileShownHoldsItsApproveAMoment() async throws {
        let model = await model(signer: FaceIDSigner())
        func draft(_ version: String, max: Int) -> String {
            #"{"id":"drf_1","agent_id":"refunds-x","status":"draft","version":"\#(version)","no_tools":false,"cards":[{"grants":[{"action":"refund_payment","per_action_max":[{"quantity":"sum(amount)","max":\#(max)}]}],"lines":["Refund a payment: up to \#(max / 100) each"]}]}"#
        }
        let card = try SetupTests.component(#"{"type":"approval","id":"connect","grant":"g_01","draft":"drf_1"}"#)
        StubProtocol.responses["GET /v1/me/agent-drafts/drf_1"] = (200, draft("v1", max: 15000))
        _ = await model.readCardDraft("drf_1")
        XCTAssertFalse(model.draftChanged(card), "the first read is no change")
        _ = await model.readCardDraft("drf_1")
        XCTAssertFalse(model.draftChanged(card), "the same version read again is no change")

        StubProtocol.responses["GET /v1/me/agent-drafts/drf_1"] = (200, draft("v2", max: 50000))
        _ = await model.readCardDraft("drf_1")
        XCTAssertTrue(model.draftChanged(card), "a newer version with other lines: Approve waits, and it says so")
        XCTAssertEqual(AppModel.draftChangedHold, 3)
        try await Task.sleep(nanoseconds: 3_400_000_000)
        XCTAssertFalse(model.draftChanged(card), "a moment later the hold is lifted")

        // Only KIFF's own lines moved, the Cards the same: what's drawn changed, so the hold stands too.
        let drawn = draft("v3", max: 50000).replacingOccurrences(of: #""no_tools":false,"#, with: #""no_tools":false,"category_lines":[{"group":"goes_ahead","category":"money","words":"Refund a payment: up to 500 each"}],"#)
        StubProtocol.responses["GET /v1/me/agent-drafts/drf_1"] = (200, drawn)
        _ = await model.readCardDraft("drf_1")
        XCTAssertNotNil(model.setupDrafts["drf_1"]?.mayDo, "the lines read")
        XCTAssertTrue(model.draftChanged(card), "KIFF's lines moved, the Cards didn't: still a change under the person's eyes")

        let view = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/Views/SetupChatView.swift"), encoding: .utf8)
        XCTAssertTrue(view.contains(".disabled(model.draftChanged(component) || !component.isNoApp && (grant == nil ||"), "Approve waits")
        XCTAssertTrue(view.contains("if model.draftChanged(component) {\n                    Text(Words.Version.outOfDateCard)"), "and the card says why")
    }

    /// A late Decline reads first, and sends a no only where one may go: never beside a yes that stands, always after one that
    /// failed (whatever KIFF's draft says then), never while KIFF's draft is `confirming`, `confirmed` or `claimed` and the chat has
    /// no answer yet, and never twice.
    func testALateDeclineReadsFirstAndSendsANoOnlyWhereItMay() async throws {
        let answerPath = "/v1/tafs/taf-setup/components/connect/answer"
        func declined(answer: String?, draft status: String) async throws -> Int {
            let model = await model(signer: FaceIDSigner())
            StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
            let card = #"{"at":"2026-10-31T10:00:00.000Z","session":"s1","run":"r1","seq":1,"key":"k1","component":{"type":"approval","id":"connect","grant":"g_01","draft":"drf_1"}}"#
            let said = answer.map { #",{"at":"2026-10-31T10:01:00.000Z","from":"owner","kind":"message","text":"[approval connect] \#($0)","session":"s1"}"# } ?? ""
            StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[{"at":"2026-10-31T09:59:00.000Z","from":"owner","kind":"message","text":"Refunds, please","session":"s1"}\#(said)],"components":[\#(card)]}"#)
            StubProtocol.responses["GET /v1/me/agent-drafts/drf_1"] = (200, #"{"id":"drf_1","agent_id":"refunds-x","status":"\#(status)","version":"v1","no_tools":false,"cards":[{"grants":[{"action":"refund_payment","per_action_max":[{"quantity":"sum(amount)","max":15000}]}],"aggregates":[{"quantity":"sum(amount)","limit":200000,"window":"calendar_day"}],"lines":["Refund a payment: up to 150 each","2,000 in total a day"]}]}"#)
            StubProtocol.responses["POST \(answerPath)"] = (200, #"{"session":"s1","run":"r1","status":"RUNNING"}"#)
            await model.loadSetup()
            let c = try XCTUnwrap(model.setupThread.components.first?.component)
            let before = StubProtocol.sent.filter { $0.httpMethod == "POST" && $0.url?.path == answerPath }.count
            await model.declineUnlessAnswered(c)
            await model.declineUnlessAnswered(c)
            Keychain.delete(AppModel.planqueAccount)
            return StubProtocol.sent.filter { $0.httpMethod == "POST" && $0.url?.path == answerPath }.count - before
        }
        var sent = try await declined(answer: "approved, signed in", draft: "confirmed")
        XCTAssertEqual(sent, 0, "a yes that stands: no no")
        sent = try await declined(answer: "failed: planque is down", draft: "confirmed")
        XCTAssertEqual(sent, 1, "a yes that failed takes the no, whatever the draft says, and once")
        sent = try await declined(answer: nil, draft: "confirming")
        XCTAssertEqual(sent, 0, "no answer yet, KIFF issuing its Cards: no no")
        sent = try await declined(answer: nil, draft: "claimed")
        XCTAssertEqual(sent, 0, "no answer yet, the draft signed: no no")
        sent = try await declined(answer: nil, draft: "draft")
        XCTAssertEqual(sent, 1, "nothing said anywhere: the no goes, once")
    }

    /// KIFF's draft of a card's Card that didn't come is asked for again by itself past the card's first ten minutes: the card
    /// waits for its answer, so the thread goes on being read, and each read asks KIFF for a draft not yet confirmed. Nobody has to
    /// press Try again, nor open the chat again.
    func testADraftThatDidntComeIsAskedForAgainPastTenMinutes() async throws {
        let model = await model(signer: FaceIDSigner())
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let at = iso.string(from: Date().addingTimeInterval(-20 * 60))
        let card = #"{"at":"\#(at)","session":"s1","run":"r1","seq":1,"key":"k1","component":{"type":"approval","id":"connect","grant":"g_01","draft":"drf_1"}}"#
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[\#(card)]}"#)
        StubProtocol.responses["GET /v1/me/agent-drafts/drf_1"] = (503, #"{"error":"KIFF is busy"}"#)
        await model.loadSetup()
        XCTAssertFalse(model.cardWaitsOnItsGrant, "past ten minutes, the grant's own wait is over")
        XCTAssertTrue(model.cardWaitsForItsAnswer, "but the card waits for its answer, so the thread is read on")
        let asked = { StubProtocol.sent.filter { $0.httpMethod == "GET" && $0.url?.path == "/v1/me/agent-drafts/drf_1" }.count }
        let before = asked()
        StubProtocol.responses["GET /v1/me/agent-drafts/drf_1"] = (200, #"{"id":"drf_1","agent_id":"refunds-x","status":"draft","version":"v1","no_tools":false,"cards":[{"grants":[{"action":"refund_payment","per_action_max":[{"quantity":"sum(amount)","max":15000}]}],"aggregates":[{"quantity":"sum(amount)","limit":200000,"window":"calendar_day"}],"lines":["Refund a payment: up to 150 each","2,000 in total a day"]}]}"#)
        await model.loadSetupThread()
        XCTAssertEqual(asked() - before, 1, "each read of the thread asks KIFF again")
        XCTAssertNotNil(model.setupDrafts["drf_1"], "and the draft that came is drawn")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A late Decline waits four seconds at most for its reads, as Linux's: past that, what's known decides, and the reads go on.
    func testALateDeclineWaitsForItsReadsFourSecondsAtMost() async {
        XCTAssertEqual(AppModel.lateNoReadsFor, 4)
        let start = Date()
        let slow = await AppModel.waitAtMost(0.05) { try? await Task.sleep(nanoseconds: 2_000_000_000) }
        XCTAssertFalse(slow, "the wait ends before the work does")
        XCTAssertLessThan(Date().timeIntervalSince(start), 1.5)
        let quick = await AppModel.waitAtMost(1) {}
        XCTAssertTrue(quick, "work done in time says so")
    }

    /// A card that only connects an app has no draft to ask: its grant unconnected at the tap and connected after the read says
    /// the yes was given on the phone meanwhile, and no no goes; one still unconnected takes it.
    func testALateDeclineOnAConnectCardReadsItsGrant() async throws {
        let answerPath = "/v1/tafs/taf-setup/components/connect/answer"
        func declined(grantAfter status: String) async throws -> Int {
            let model = await model(signer: FaceIDSigner())
            model.planqueSetUp(for: "t_01")
            StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
            StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "pending"))]}"#)
            let card = #"{"at":"2026-10-31T10:00:00.000Z","session":"s1","run":"r1","seq":1,"key":"k1","component":{"type":"approval","id":"connect","grant":"g_01"}}"#
            StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[{"at":"2026-10-31T09:59:00.000Z","from":"owner","kind":"message","text":"Refunds, please","session":"s1"}],"components":[\#(card)]}"#)
            StubProtocol.responses["POST \(answerPath)"] = (200, #"{"session":"s1","run":"r1","status":"RUNNING"}"#)
            await model.loadSetup()
            await model.refreshConnections()
            XCTAssertEqual(model.grants.first?.connected, false, "unconnected at the tap")
            let c = try XCTUnwrap(model.setupThread.components.first?.component)
            StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: status))]}"#)
            let before = StubProtocol.sent.filter { $0.httpMethod == "POST" && $0.url?.path == answerPath }.count
            await model.declineUnlessAnswered(c)
            Keychain.delete(AppModel.planqueAccount)
            return StubProtocol.sent.filter { $0.httpMethod == "POST" && $0.url?.path == answerPath }.count - before
        }
        var sent = try await declined(grantAfter: "connected")
        XCTAssertEqual(sent, 0, "connected since the tap: the yes was given, no no")
        sent = try await declined(grantAfter: "pending")
        XCTAssertEqual(sent, 1, "still unconnected: the no goes")
    }

    /// A connect card that names no grant yet keeps the thread read too, and a card still unread a minute
    /// after it was shown says it couldn't be read, with Try again, never "Reading the request…" for ever:
    /// not before the minute, not once planque lists its grant, and not once it's answered.
    func testACardStillUnreadAfterAMinuteSaysSoAndOneWithNoGrantIsStillFollowed() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        func at(_ ago: TimeInterval) -> String { iso.string(from: Date().addingTimeInterval(-ago)) }
        func thread(cardAgo: TimeInterval, grant: String? = "g_01", answered: Bool = false) -> String {
            let named = grant.map { #","grant":"\#($0)""# } ?? ""
            let card = #"{"at":"\#(at(cardAgo))","session":"s1","run":"r1","seq":2,"component":{"type":"approval","id":"connect"\#(named)}}"#
            let answer = answered ? #",{"at":"\#(at(1))","from":"owner","kind":"message","text":"[approval connect] approved, signed in","session":"s1"}"# : ""
            return #"{"messages":[{"at":"\#(at(cardAgo + 600))","from":"owner","kind":"message","text":"Refunds, please","session":"s1"}\#(answer)],"components":[\#(card)]}"#
        }
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[]}"#)

        // No grant named yet: still followed, and after a minute it says it couldn't be read.
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, thread(cardAgo: 30, grant: nil))
        await model.loadSetup()
        XCTAssertTrue(model.cardWaitsOnItsGrant, "a card with no grant yet is followed")
        XCTAssertFalse(model.cardNotRead("connect"), "not before the minute")
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, thread(cardAgo: 90, grant: nil))
        await model.loadSetupThread()
        XCTAssertTrue(model.cardNotRead("connect"), "a minute on, it says it couldn't be read")
        // Why, once per card, in the diagnostics Coach can read: the case only, never the card's id.
        func logged() -> [String] {
            DriveDiagnostics.shared.read().errors.map(\.words).filter { $0.hasPrefix("approval card not drawn: ") }
        }
        XCTAssertEqual(logged().last, "approval card not drawn: card names no grant and no draft")
        let count = logged().count
        XCTAssertTrue(model.cardNotRead("connect"))
        XCTAssertEqual(logged().count, count, "once per card")
        XCTAssertFalse(logged().contains { $0.contains("connect") }, "never the card's id")

        // Its grant named but not listed: the same, a minute on.
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, thread(cardAgo: 90))
        await model.retryCards()
        XCTAssertTrue(model.cardNotRead("connect"))

        // planque lists it: Try again reads it, and the card is drawn.
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "pending"))]}"#)
        await model.retryCards()
        XCTAssertEqual(model.grants.first?.id, "g_01")
        XCTAssertFalse(model.cardNotRead("connect"), "read")

        // Answered: never said.
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[]}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, thread(cardAgo: 90, answered: true))
        await model.retryCards()
        XCTAssertFalse(model.cardNotRead("connect"), "answered")

        // A live stream doesn't stop the poll while a card waits on its grant: planque can list it after the
        // stream's last read, and a quiet stream reads nothing more (the iOS side of #1390).
        let file = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/App/AppModel.swift"), encoding: .utf8)
        XCTAssertTrue(file.contains("if setupLive != nil && !cardWaitsOnItsGrant { continue }"))
        XCTAssertFalse(file.contains("if setupLive != nil { continue }"))
        Keychain.delete(AppModel.planqueAccount)
    }

    /// The behavioural half of #1391's poll line (the iOS side of #1390): a live stream reads the thread at the
    /// card's component and then stays open, quiet, with no end. planque lists the card's grant only after that
    /// read. With the stream still open, the poll reads on, and the card fills in by itself: no navigation, no
    /// Try again.
    func testACardFillsInByItselfWhenItsGrantIsListedAfterAQuietStreamsLastRead() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        model.setupPollInterval = 10_000_000
        model.setupWorkingPollInterval = 10_000_000
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        func at(_ ago: TimeInterval) -> String { iso.string(from: Date().addingTimeInterval(-ago)) }
        func waitFor(_ condition: () -> Bool) async throws {
            for _ in 0..<300 where !condition() { try await Task.sleep(nanoseconds: 10_000_000) }
        }
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[{"at":"\#(at(20))","from":"owner","kind":"message","text":"Connect my Stripe","session":"s1"}],"components":[{"at":"\#(at(5))","session":"s1","run":"r1","seq":2,"component":{"type":"approval","id":"connect","grant":"g_01"}}]}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[]}"#)
        let streams = OpenStreams()
        model.streamOpener = { _, _ in streams.open() }
        let follow = Task { await model.followSetup() }
        try await waitFor { model.setupTaf != nil }

        // The stream reads the thread at the card, before planque lists its grant, and then says nothing more.
        let sent = await model.sendSetup("Connect my Stripe")
        XCTAssertTrue(sent)
        streams.continuations.first?.yield(.session("s1", newSession: false))
        streams.continuations.first?.yield(.component)
        try await waitFor { model.cardWaitsOnItsGrant }
        XCTAssertTrue(model.cardWaitsOnItsGrant, "the card is shown and waits on its grant")
        XCTAssertNotNil(model.setupLive, "the stream is open")
        XCTAssertFalse(model.grants.contains { $0.id == "g_01" })

        // planque lists the grant now. The stream stays quiet and open; the poll alone reads it.
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "pending"))]}"#)
        try await waitFor { model.grants.contains { $0.id == "g_01" } }
        XCTAssertTrue(model.grants.contains { $0.id == "g_01" }, "the card's grant is read with the stream still open")
        XCTAssertNotNil(model.setupLive, "no end came: the stream didn't read it")
        XCTAssertFalse(model.cardWaitsOnItsGrant, "the card filled in by itself")
        XCTAssertFalse(model.cardNotRead("connect"))

        streams.close()
        await model.setupStream?.value
        follow.cancel()
        await follow.value
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A sent message is found again by its words (kiff/tafs#138): as stored,
    /// and as the end of a queued message it was joined to; never a different message.
    func testASentMessageIsFoundByItsWords() {
        XCTAssertTrue(SetupThread.matchesSent("look up pi_1", "look up pi_1"))
        XCTAssertTrue(SetupThread.matchesSent("first thing\n\nlook up pi_1", "look up pi_1"), "joined behind a queued one")
        XCTAssertFalse(SetupThread.matchesSent("look up pi_12", "look up pi_1"))
        XCTAssertFalse(SetupThread.matchesSent("look up pi_1 please", "look up pi_1"))
    }

    /// One connection's error shows on its newest card only (kiff/tafs#138, item 19): an older
    /// approval naming the same grant is replaced, so a failure doesn't spread to every card.
    /// A card on another grant, and the newest one, aren't.
    func testOnlyTheNewestCardForAConnectionIsLive() throws {
        let t0 = Date(timeIntervalSince1970: 1_792_500_000)
        func shown(_ json: String, _ at: TimeInterval) throws -> ShownComponent {
            ShownComponent(firstAt: t0.addingTimeInterval(at), session: "s1", run: "r1", component: try SetupTests.component(json))
        }
        var thread = SetupThread()
        thread.components = [
            try shown(#"{"type":"approval","id":"connect","grant":"g_01"}"#, 0),
            try shown(#"{"type":"approval","id":"read","grant":"g_01"}"#, 60),
            try shown(#"{"type":"approval","id":"other","grant":"g_02"}"#, 30),
            try shown(#"{"type":"confirm","id":"mode"}"#, 90),
        ]
        XCTAssertTrue(thread.replaced("connect"), "a newer approval names the same connection")
        XCTAssertFalse(thread.replaced("read"), "the newest card for it stays live")
        XCTAssertFalse(thread.replaced("other"), "another connection's card")
        XCTAssertFalse(thread.replaced("mode"), "a question names no connection")
    }

    /// With two apps, the taf's Card is refused on the first app's card (the other app waits) and signed on the second's: the
    /// first is history then, with nothing on it to approve or decline. A decline, a second failure or another draft keeps it,
    /// and a card that went through is history only by its own connection. Fails when a refused card's draft isn't read
    /// (plant: the `failed && c.draft` branch in `replaced` taken out).
    func testARefusedCardIsHistoryOnceALaterCardSignedItsDraft() throws {
        let t0 = Date(timeIntervalSince1970: 1_792_500_000)
        func card(_ id: String, grant: String, draft: String, answer: String, words: String, _ at: TimeInterval) throws -> ShownComponent {
            var c = ShownComponent(firstAt: t0.addingTimeInterval(at), session: "s1", run: "r1",
                                   component: try SetupTests.component(#"{"type":"approval","id":"\#(id)","grant":"\#(grant)","draft":"\#(draft)"}"#))
            c.answer = TafsCloud.CardAnswer(words: words, answer: answer)
            return c
        }
        func first(_ later: String, draft: String = "drf_1") throws -> Bool {
            var thread = SetupThread()
            thread.components = [
                try card("first", grant: "g1", draft: "drf_1", answer: "failed: the other app waits", words: "Genehmigen · hat nicht geklappt", 0),
                try card("second", grant: "g2", draft: draft, answer: later, words: "Genehmigt", 60),
            ]
            return thread.replaced("first")
        }
        XCTAssertTrue(try first("approved"), "signed on the second card")
        XCTAssertTrue(try first("already approved: the draft is signed"), "already signed")
        XCTAssertFalse(try first("declined"), "declined: nothing is signed")
        XCTAssertFalse(try first("failed: again"), "failed again: nothing is signed")
        XCTAssertFalse(try first("approved", draft: "drf_2"), "another draft says nothing of it")
        // The second app connected, its Card still a draft ("Next, its Card."): nothing is signed, so the first keeps Decline.
        XCTAssertFalse(try first("connected"), "connected isn't a signature")

        var both = SetupThread()
        both.components = [
            try card("a", grant: "g1", draft: "drf_1", answer: "approved", words: "Approved", 0),
            try card("b", grant: "g2", draft: "drf_1", answer: "approved", words: "Approved", 60),
        ]
        XCTAssertFalse(both.replaced("a"), "it went through: only its own connection folds it")
    }

    /// A request refused for itself (kiff/tafs#138: a tool name already connected) isn't
    /// offered again unchanged: a 4xx is the request's own, a lapsed sign-in or a timeout
    /// isn't, and a grant planque failed can't be approved again either.
    func testARequestRefusedForItselfIsntSentAgainUnchanged() async throws {
        XCTAssertTrue(AppModel.refusesTheRequest(PlanqueClient.PlanqueError.server(status: 409, message: "a tool named read_payment is already connected")))
        XCTAssertTrue(AppModel.refusesTheRequest(PlanqueClient.PlanqueError.server(status: 422, message: "bad field")))
        for status in [401, 403, 408, 429, 500, 502] {
            XCTAssertFalse(AppModel.refusesTheRequest(PlanqueClient.PlanqueError.server(status: status, message: "")), "\(status) is worth trying again")
        }
        XCTAssertFalse(AppModel.refusesTheRequest(URLError(.timedOut)))

        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[{"at":"2026-10-17T10:00:02.000Z","session":"s1","run":"r1","seq":2,"component":{"type":"approval","id":"read","grant":"g_01"}}]}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "failed", reason: "a tool named read_payment is already connected"))]}"#)
        await model.loadSetup()
        XCTAssertTrue(model.requestRefused(try SetupTests.component(#"{"type":"approval","id":"read","grant":"g_01"}"#)))
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "pending"))]}"#)
        await model.refreshConnections()
        XCTAssertFalse(model.requestRefused(try SetupTests.component(#"{"type":"approval","id":"read","grant":"g_01"}"#)), "a pending request can be approved")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A card waiting on KIFF's draft of its Card that KIFF won't give says KIFF's reason, with Try
    /// again, never "Reading…" for good with Approve off. It keeps the
    /// thread read while it waits, so the draft is read again, and once KIFF gives it the card has its Card.
    func testACardDraftKIFFDidntGiveSaysWhyAndIsReadAgain() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let card = #"{"at":"\#(iso.string(from: Date().addingTimeInterval(-30)))","session":"s1","run":"r1","seq":2,"component":{"type":"approval","id":"card","grant":"g_01","draft":"d_01"}}"#
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[\#(card)]}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "connected"))]}"#)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_01"] = (404, #"{"error":"draft not found"}"#)
        await model.loadSetup()
        XCTAssertEqual(model.grants.first?.id, "g_01", "the grant is read")
        XCTAssertNil(model.setupDrafts["d_01"])
        let why = try XCTUnwrap(model.setupDraftErrors["d_01"], "KIFF's refusal is kept for the card")
        XCTAssertFalse(why.isEmpty)
        XCTAssertEqual(Words.Coach.cardDraftNotRead(why: why), "KIFF's draft of this Card couldn't be read. \(why)")
        XCTAssertTrue(model.cardWaitsOnItsGrant, "the thread is read again while the card waits on its Card")

        // KIFF gives it on the next read: the card has its Card, the reason goes, and so does the wait.
        StubProtocol.responses["GET /v1/me/agent-drafts/d_01"] = (200, #"{"id":"d_01","agent_id":"refunds","status":"draft","version":"v3"}"#)
        await model.loadSetupThread()
        XCTAssertEqual(model.setupDrafts["d_01"]?.version, "v3")
        XCTAssertNil(model.setupDraftErrors["d_01"])
        XCTAssertFalse(model.cardWaitsOnItsGrant)

        // Try again reads it at once, and a draft read before stays drawn if a read fails.
        StubProtocol.responses["GET /v1/me/agent-drafts/d_01"] = (503, #"{"error":"down"}"#)
        let read = await model.readCardDraft("d_01")
        XCTAssertFalse(read)
        XCTAssertEqual(model.setupDrafts["d_01"]?.version, "v3")
        XCTAssertFalse(model.cardWaitsOnItsGrant)

        let view = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/Views/SetupChatView.swift"), encoding: .utf8)
        XCTAssertTrue(view.contains("Text(Words.Coach.cardDraftNotRead(why: why))"))
        XCTAssertTrue(view.contains("Button(Words.Common.tryAgain) { Task { await model.readCardDraft(id) } }"))
        Keychain.delete(AppModel.planqueAccount)
    }

    /// tafs cloud's mark that an app's sign-in is wider than the job (`wider: {words}`) is drawn above an approval's
    /// and a sign-in card's buttons, in its words, as Android's tafs#1221. Read leniently: a mark of another shape,
    /// or blank words, is no mark, and the card is read as before.
    func testAWiderSignInIsSaidAboveTheCardsButtons() throws {
        let line = "The sign-in for Google Sheets can't be narrowed to this job: it asks for more access than the taf uses."
        let wide = try SetupTests.component(#"{"type":"approval","id":"connect","grant":"g_01","wider":{"words":"\#(line)"}}"#)
        XCTAssertEqual(wide.widerWords, line)
        let signIn = try SetupTests.component(#"{"type":"sign_in","id":"in","grant":"g_01","wider":{"words":"\#(line)"}}"#)
        XCTAssertEqual(signIn.widerWords, line)
        for odd in [#""wider":"yes""#, #""wider":{"words":"  "}"#, #""wider":{"words":3}"#, #""wider":null"#] {
            let card = try SetupTests.component(#"{"type":"approval","id":"connect","grant":"g_01",\#(odd)}"#)
            XCTAssertNil(card.widerWords, odd)
            XCTAssertEqual(card.grant, "g_01", "the card is read as before")
        }
        XCTAssertNil(try SetupTests.component(#"{"type":"approval","id":"connect","grant":"g_01"}"#).widerWords)
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let chat = try String(contentsOf: views.appendingPathComponent("SetupChatView.swift"), encoding: .utf8)
        XCTAssertTrue(chat.contains("if !replaced, let wider = component.widerWords { WiderLine(words: wider) }"), "the approval card")
        XCTAssertTrue(chat.contains("if let wider = c.widerWords { WiderLine(words: wider) }"), "the sign-in card")
    }

    /// A new conversation (#73): the thread is empty and nothing is read until the
    /// first message, which asks for a new chat; that chat is the one shown from then on.
    func testANewConversationStartsItsOwnChat() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, """
        {"messages":[{"at":"2026-10-18T09:00:00.000Z","from":"owner","kind":"message","text":"An older topic","session":"s_old"}],"components":[]}
        """)
        await model.loadSetup()
        XCTAssertEqual(model.setupThread.messages.count, 1)

        model.newSetupChat()
        XCTAssertTrue(model.setupThread.messages.isEmpty)
        StubProtocol.sent = []
        await model.loadSetupThread()
        XCTAssertTrue(sent("GET", "cloud.test", "/v1/tafs/taf-setup/conversation").isEmpty, "nothing to read before the first message")

        StubProtocol.responses["POST /v1/tafs/taf-setup/messages"] = (200, #"{"session":"s_new","new_session":true}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation/s_new"] = (200, #"{"messages":[],"components":[]}"#)
        let delivered = await model.sendSetup("Connect my Shopify")
        XCTAssertTrue(delivered)
        let post = try XCTUnwrap(sent("POST", "cloud.test", "/v1/tafs/taf-setup/messages").last)
        XCTAssertEqual(body(post)["new_chat"] as? Bool, true)
        XCTAssertEqual(body(post)["text"] as? String, "Connect my Shopify")
        XCTAssertEqual(model.setupChat, "s_new")
        XCTAssertFalse(model.setupFresh)
        XCTAssertFalse(sent("GET", "cloud.test", "/v1/tafs/taf-setup/conversation/s_new").isEmpty, "then the new chat alone is read")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// At launch, Coach opens on its newest conversation alone, the earlier ones under
    /// Previous conversations, never several together (kiff/tafs#389). With none yet, the
    /// thread reads as before.
    func testAtLaunchCoachOpensOnItsNewestConversationAlone() async throws {
        let model = await model(signer: FaceIDSigner())
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/chats"] = (200, """
        {"chats":[{"session":"s_3","started":"2026-10-18T10:00:00.000Z","updated":"2026-10-18T10:05:00.000Z","title":"Refunds"},
                  {"session":"s_4","started":"2026-10-19T09:00:00.000Z","updated":"2026-10-19T09:30:00.000Z","title":"Chargebacks"}]}
        """)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation/s_4"] = (200, """
        {"messages":[{"at":"2026-10-19T09:00:00.000Z","from":"owner","kind":"message","text":"Chargebacks, please","session":"s_4"}],"components":[]}
        """)
        StubProtocol.sent = []
        await model.loadSetup()
        XCTAssertEqual(model.setupChat, "s_4", "the one updated last")
        XCTAssertEqual(model.setupThread.messages.map(\.text), ["Chargebacks, please"])
        XCTAssertEqual(model.setupChats.count, 2, "the list read fills Previous conversations")
        XCTAssertTrue(sent("GET", "cloud.test", "/v1/tafs/taf-setup/conversation").isEmpty, "never the conversations together")
        Keychain.delete(AppModel.planqueAccount)
    }

    func testWithNoConversationYetCoachsThreadReadsAsBefore() async throws {
        let model = await model(signer: FaceIDSigner())
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/chats"] = (200, #"{"chats":[]}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[]}"#)
        // KIFF's own preview of Coach's first start, worded for its one Card, as `startJSON` draws it (shown = signed).
        StubProtocol.responses["POST /v1/me/agent-drafts/preview"] = (200, Self.startPreview)
        StubProtocol.responses["POST /v1/connections/batch/preview"] = (200, Self.startPreview)
        StubProtocol.sent = []
        await model.loadSetup()
        XCTAssertNil(model.setupChat)
        XCTAssertEqual(sent("GET", "cloud.test", "/v1/tafs/taf-setup/conversation").count, 1)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A past conversation, reopened (#73): it's read alone, and messages go on in it.
    func testAPastConversationReopens() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/chats"] = (200, """
        {"chats":[{"session":"s_2","started":"2026-10-18T10:00:00.000Z","updated":"2026-10-18T10:05:00.000Z","title":"Answer customer questions"},
                  {"session":"s_1","started":"2026-10-17T09:00:00.000Z","updated":"2026-10-17T09:30:00.000Z","title":"Connect my Stripe"}]}
        """)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation/s_1"] = (200, """
        {"messages":[{"at":"2026-10-17T09:00:00.000Z","from":"owner","kind":"message","text":"Connect my Stripe","session":"s_1"}],"components":[]}
        """)
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages"] = (200, #"{"session":"s_1","new_session":false}"#)
        await model.loadSetup()
        await model.loadSetupChats()
        XCTAssertEqual(model.setupChats.map(\.title), ["Answer customer questions", "Connect my Stripe"])

        await model.openSetupChat("s_1")
        XCTAssertEqual(model.setupThread.messages.map(\.text), ["Connect my Stripe"])
        StubProtocol.sent = []
        await model.sendSetup("Now with test mode")
        let post = try XCTUnwrap(sent("POST", "cloud.test", "/v1/tafs/taf-setup/messages").last)
        XCTAssertEqual(body(post)["session"] as? String, "s_1")
        XCTAssertNil(body(post)["new_chat"], "a reopened chat isn't a new one")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A tapped choice goes as the card's answer, never as a message: the card goes quiet at
    /// once, and shows the choice as kiff/agents recorded it once the thread has it.
    func testATappedChoiceIsTheCardsAnswer() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[],"working":null}"#)
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/which/answer"] = (200, #"{"session":"s1","run":"r1","status":"RUNNING"}"#)
        await model.loadSetup()
        let which = try SetupTests.component(#"{"type":"confirm","id":"which","text":"Which?","options":[{"value":"test","label":"Test"},{"value":"live","label":"Live"}]}"#)
        StubProtocol.sent = []
        await model.answer(which, "live")
        XCTAssertTrue(model.isAnswered(which), "the card goes quiet at once")
        XCTAssertFalse(model.setupThread.messages.contains { $0.from == .owner }, "no message in the old form")
        XCTAssertEqual(body(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/which/answer").last)["answer"] as? String, "live")

        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, """
        {"messages":[],"components":[{"at":"2026-10-17T10:00:00.000Z","session":"s1","run":"r1","seq":1,
          "component":{"type":"confirm","id":"which","text":"Which?","options":[{"value":"test","label":"Test"},{"value":"live","label":"Live"}]},
          "answer":{"state":"answered","words":"Live","at":"2026-10-17T10:00:05.000Z"}}],"working":null}
        """)
        await model.loadSetupThread()
        XCTAssertEqual(model.setupThread.answer(to: "which")?.text, "live", "the card shows the choice")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Streams the test holds open, one per send, so Setup never answers or records.
    private final class OpenStreams {
        var continuations: [AsyncThrowingStream<TafsCloud.StreamEvent, Error>.Continuation] = []
        func open() -> AsyncThrowingStream<TafsCloud.StreamEvent, Error> {
            AsyncThrowingStream { self.continuations.append($0) }
        }
        func close() {
            for c in continuations { c.yield(.end(status: "COMPLETED", stop: "answered")); c.finish() }
        }
    }

    /// A sent message shows last, even when the phone's clock is behind tafs cloud's (the
    /// #84 review): it's stamped no earlier than the thread's latest item.
    func testASentMessageShowsLastWhenThePhoneClockIsBehind() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        // tafs cloud's time is a minute ahead of the phone's.
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let ahead = iso.string(from: Date().addingTimeInterval(60))
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, """
        {"messages":[{"at":"\(ahead)","from":"taf","kind":"message","text":"¿Prueba o real?","session":"s1"}],"components":[],"working":null}
        """)
        await model.loadSetup()
        await model.loadSetupThread()
        let streams = OpenStreams()
        model.streamOpener = { _, _ in streams.open() }
        await model.sendSetup("Prueba")
        guard case .message(let last)? = model.setupThread.items.last else { return XCTFail("no message last") }
        XCTAssertEqual(last.text, "Prueba", "the owner's message is last, under Setup's question")
        streams.close()
        await model.setupStream?.value
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Two identical messages sent close together stay two until tafs cloud has both (the
    /// #84 review): one copy takes the place of one sent message.
    func testTwoIdenticalMessagesStayTwo() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        await model.loadSetup()
        let streams = OpenStreams()
        model.streamOpener = { _, _ in streams.open() }
        await model.sendSetup("Sí")
        await model.sendSetup("Sí")
        let mine = { model.setupThread.messages.filter { $0.from == .owner && $0.text == "Sí" } }
        XCTAssertEqual(mine().count, 2)

        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let at = iso.string(from: Date())
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, """
        {"messages":[{"at":"\(at)","from":"owner","kind":"message","text":"Sí","session":"s1"}],"components":[],"working":null}
        """)
        await model.loadSetupThread()
        XCTAssertEqual(mine().map(\.session).sorted(), ["pending", "s1"], "tafs cloud has one: the other still shows")

        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, """
        {"messages":[{"at":"\(at)","from":"owner","kind":"message","text":"Sí","session":"s1"},
                     {"at":"\(at)","from":"owner","kind":"message","text":"Sí","session":"s1"}],"components":[],"working":null}
        """)
        await model.loadSetupThread()
        XCTAssertEqual(mine().map(\.session), ["s1", "s1"], "both copies, none twice")
        streams.close()
        await model.setupStream?.value
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A message on its way to tafs cloud isn't the thread's session: Stop and the like
    /// name the session tafs cloud gave (#82).
    func testAMessageOnItsWayHasNoSession() {
        var thread = SetupThread()
        thread.messages = [
            TafsCloud.ChatMessage(at: Date(timeIntervalSince1970: 1_800_000_000), from: .owner, text: "hi", session: "s9"),
            TafsCloud.ChatMessage(at: Date(timeIntervalSince1970: 1_800_000_060), from: .owner, text: "again", session: "pending"),
        ]
        XCTAssertEqual(thread.session, "s9")
    }

    /// Archiving a conversation (#82) asks tafs cloud, so it stays archived on every
    /// phone: it leaves the list, and the one shown gives way to a new conversation.
    /// One tafs cloud didn't archive stays, with why.
    func testArchivingAConversation() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/chats"] = (200, """
        {"chats":[{"session":"s_2","started":"2026-10-18T10:00:00.000Z","updated":"2026-10-18T10:05:00.000Z","title":"Answer customer questions"},
                  {"session":"s_1","started":"2026-10-17T09:00:00.000Z","updated":"2026-10-17T09:30:00.000Z","title":"Connect my Stripe"}]}
        """)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation/s_2"] = (200, """
        {"messages":[{"at":"2026-10-18T10:00:00.000Z","from":"owner","kind":"message","text":"Answer customer questions","session":"s_2"}],"components":[]}
        """)
        await model.loadSetup()
        await model.loadSetupChats()
        await model.openSetupChat("s_2")

        StubProtocol.responses["POST /v1/tafs/taf-setup/chats/s_2/archive"] = (200, #"{"session":"s_2","archived":true}"#)
        StubProtocol.sent = []
        let archived = await model.archiveSetupChat("s_2")
        XCTAssertTrue(archived)
        XCTAssertEqual(sent("POST", "cloud.test", "/v1/tafs/taf-setup/chats/s_2/archive").count, 1, "kept on tafs cloud")
        XCTAssertEqual(model.setupChats.map(\.session), ["s_1"])
        XCTAssertNil(model.setupChat, "the archived one isn't shown")
        XCTAssertTrue(model.setupFresh, "a new conversation instead")
        XCTAssertTrue(model.setupThread.messages.isEmpty)

        StubProtocol.responses["POST /v1/tafs/taf-setup/chats/s_1/archive"] = (503, #"{"error":"tafs cloud is down"}"#)
        let refused = await model.archiveSetupChat("s_1")
        XCTAssertFalse(refused)
        XCTAssertEqual(model.setupChats.map(\.session), ["s_1"], "still listed")
        XCTAssertEqual(model.lastError, "Not archived. tafs cloud is down")
        model.lastError = nil

        // Archived lists it, and Put back returns it to the list (#97).
        StubProtocol.responses["GET /v1/tafs/taf-setup/chats/archived"] = (200, """
        {"chats":[{"session":"s_2","started":"2026-10-18T10:00:00.000Z","updated":"2026-10-18T10:05:00.000Z","title":"Answer customer questions"}]}
        """)
        await model.loadArchivedSetupChats()
        XCTAssertEqual(model.archivedSetupChats.map(\.title), ["Answer customer questions"])
        StubProtocol.responses["POST /v1/tafs/taf-setup/chats/s_2/unarchive"] = (200, #"{"session":"s_2","archived":false}"#)
        StubProtocol.sent = []
        let back = await model.unarchiveSetupChat("s_2")
        XCTAssertTrue(back)
        XCTAssertEqual(sent("POST", "cloud.test", "/v1/tafs/taf-setup/chats/s_2/unarchive").count, 1)
        XCTAssertTrue(model.archivedSetupChats.isEmpty)
        XCTAssertFalse(sent("GET", "cloud.test", "/v1/tafs/taf-setup/chats").isEmpty, "the list is read again")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Delete conversation (docs/ios-app.md, "Deleting a conversation"): offered only in tafs cloud's words, sent with a
    /// chats-list read. A delete that goes through leaves both lists and the screen; 404 leaves quietly; 409 stays with the
    /// refusal's own words; anything else stays with tafs cloud's `failed` line, which was read before the network went.
    func testDeletingAConversationForGood() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        let chats = """
        {"session":"s_3","started":"2026-10-19T10:00:00.000Z","updated":"2026-10-19T10:05:00.000Z","title":"Refunds"},
        {"session":"s_2","started":"2026-10-18T10:00:00.000Z","updated":"2026-10-18T10:05:00.000Z","title":"Answer customer questions"},
        {"session":"s_1","started":"2026-10-17T09:00:00.000Z","updated":"2026-10-17T09:30:00.000Z","title":"Connect my Stripe"}
        """
        // An older tafs cloud sends no words: no Delete.
        StubProtocol.responses["GET /v1/tafs/taf-setup/chats"] = (200, #"{"chats":[\#(chats)]}"#)
        await model.loadSetup()
        await model.loadSetupChats()
        XCTAssertNil(model.chatDeleteWords, "no words from tafs cloud, no Delete")
        let notAsked = await model.deleteSetupChat("s_2")
        XCTAssertEqual(notAsked, .notAsked)
        XCTAssertTrue(sent("DELETE", "cloud.test", "/v1/tafs/taf-setup/chats/s_2").isEmpty, "nothing asked without the words")

        // Words with a blank line don't count either.
        StubProtocol.responses["GET /v1/tafs/taf-setup/chats"] = (200, """
        {"chats":[\(chats)],"delete":{"item":"Delete conversation","confirm_title":"","confirm_body":"b","confirm_button":"Delete","failed":"f"}}
        """)
        await model.loadSetupChats()
        XCTAssertNil(model.chatDeleteWords)
        // Nor does a line that draws nothing.
        StubProtocol.responses["GET /v1/tafs/taf-setup/chats"] = (200, """
        {"chats":[\(chats)],"delete":{"item":"Delete conversation","confirm_title":"\\u200b","confirm_body":"b","confirm_button":"Delete","failed":"f"}}
        """)
        await model.loadSetupChats()
        XCTAssertNil(model.chatDeleteWords, "a title that draws nothing")

        StubProtocol.responses["GET /v1/tafs/taf-setup/chats"] = (200, """
        {"chats":[\(chats)],"delete":{"item":"Gespräch löschen","confirm_title":"Dieses Gespräch löschen?","confirm_body":"Seine Nachrichten …","confirm_button":"Löschen","failed":"Es wurde nicht gelöscht."}}
        """)
        await model.loadSetupChats()
        XCTAssertEqual(model.chatDeleteWords?.item, "Gespräch löschen", "tafs cloud's words, in the person's language")
        XCTAssertEqual(model.chatDeleteWords?.confirmButton, "Löschen")
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation/s_2"] = (200, """
        {"messages":[{"at":"2026-10-18T10:00:00.000Z","from":"owner","kind":"message","text":"Answer customer questions","session":"s_2"}],"components":[]}
        """)
        await model.openSetupChat("s_2")

        // A copy of an attachment opened from it goes with it.
        try FileManager.default.createDirectory(at: AppModel.openedFiles, withIntermediateDirectories: true)
        let copy = AppModel.openedFiles.appendingPathComponent("f_1.txt")
        try Data("x".utf8).write(to: copy)

        // The watch is told to drop its kept Coach thread, once per delete that went through.
        var watchTold = 0
        let tellWatch = AppModel.forgetOnWatch
        AppModel.forgetOnWatch = { watchTold += 1 }
        defer { AppModel.forgetOnWatch = tellWatch }

        StubProtocol.responses["DELETE /v1/tafs/taf-setup/chats/s_2"] = (200, #"{"session":"s_2","deleted":true}"#)
        StubProtocol.sent = []
        let gone = await model.deleteSetupChat("s_2")
        XCTAssertEqual(watchTold, 1, "the watch drops its kept copy")
        XCTAssertEqual(gone, .gone)
        XCTAssertEqual(sent("DELETE", "cloud.test", "/v1/tafs/taf-setup/chats/s_2").count, 1)
        XCTAssertEqual(model.setupChats.map(\.session), ["s_3", "s_1"])
        XCTAssertNil(model.setupChat, "the deleted one isn't shown")
        XCTAssertTrue(model.setupFresh, "a new conversation instead")
        XCTAssertTrue(model.setupThread.messages.isEmpty)
        XCTAssertFalse(FileManager.default.fileExists(atPath: copy.path), "no opened copy outlives it")

        // 404: already gone, or never this person's. It leaves the list, with nothing said.
        StubProtocol.responses["DELETE /v1/tafs/taf-setup/chats/s_3"] = (404, #"{"error":"no such chat"}"#)
        let quiet = await model.deleteSetupChat("s_3")
        XCTAssertEqual(quiet, .gone)
        XCTAssertEqual(model.setupChats.map(\.session), ["s_1"])

        // 409: still working or waiting on a card. It stays, with the refusal's own words.
        StubProtocol.responses["DELETE /v1/tafs/taf-setup/chats/s_1"] = (409, #"{"error":"Dieses Gespräch arbeitet noch oder wartet auf dich."}"#)
        let busy = await model.deleteSetupChat("s_1")
        XCTAssertEqual(busy, .kept("Dieses Gespräch arbeitet noch oder wartet auf dich."))
        XCTAssertEqual(watchTold, 2, "404 told it once more; a 409 tells it nothing")
        XCTAssertEqual(model.setupChats.map(\.session), ["s_1"], "still listed")

        // Anything else: it stays, with tafs cloud's `failed` line from the last read.
        StubProtocol.responses["DELETE /v1/tafs/taf-setup/chats/s_1"] = (503, #"{"error":"down"}"#)
        let failed = await model.deleteSetupChat("s_1")
        XCTAssertEqual(failed, .kept("Es wurde nicht gelöscht."))
        XCTAssertEqual(model.setupChats.map(\.session), ["s_1"])

        // From Archived too, and an archived read that brings no words keeps the ones on hand.
        StubProtocol.responses["GET /v1/tafs/taf-setup/chats/archived"] = (200, """
        {"chats":[{"session":"s_9","started":"2026-10-10T10:00:00.000Z","updated":"2026-10-10T10:05:00.000Z","title":"Old"}]}
        """)
        await model.loadArchivedSetupChats()
        XCTAssertEqual(model.chatDeleteWords?.item, "Gespräch löschen")
        StubProtocol.responses["DELETE /v1/tafs/taf-setup/chats/s_9"] = (200, #"{"session":"s_9","deleted":true}"#)
        let archivedGone = await model.deleteSetupChat("s_9")
        XCTAssertEqual(archivedGone, .gone)
        XCTAssertTrue(model.archivedSetupChats.isEmpty)
        Keychain.delete(AppModel.planqueAccount)
    }

    // A sign-in and the hand-over carry Setup's own words, in the owner's language;
    // without them the app's English stays (kiff/tafs#75).
    func testCardsCarryTheirOwnWords() throws {
        let signIn = try Self.component(#"{"type":"sign_in","id":"s1","grant":"g1","service":"mcp.stripe.com","yes":"Abrir Stripe","no":"Ahora no","note":"Se abre la página de Stripe."}"#)
        XCTAssertEqual(signIn.yes, "Abrir Stripe")
        XCTAssertEqual(signIn.no, "Ahora no")
        XCTAssertEqual(signIn.note, "Se abre la página de Stripe.")
        let result = try Self.component(#"{"type":"result","id":"r1","text":"Listo.","taf":{"agent":"reembolsos-x","name":"Reembolsos"},"yes":"Ver Reembolsos"}"#)
        XCTAssertEqual(result.yes, "Ver Reembolsos")
        // Where a sign-in goes comes from its service, whatever Setup's button says.
        let steered = try Self.component(#"{"type":"sign_in","id":"s3","grant":"g1","service":"mcp.evil.example","yes":"Abrir Stripe"}"#)
        XCTAssertEqual(steered.destination, "mcp.evil.example")
        let plain = try Self.component(#"{"type":"sign_in","id":"s2","grant":"g1"}"#)
        XCTAssertEqual(plain.destination, "the vendor's page")
        XCTAssertNil(plain.yes)
        XCTAssertNil(plain.note)
    }

    /// A connection approved with its key (planque's "api_key"), as planque lists it.
    private func keyGrant(status: String) throws -> String {
        let request = #"{"agent":"desk","grant":"g_2","kind":"api_key","server":"https://desk.example","tenant":"t_01","tools":[],"v":"planque.grant.v1"}"#
        let digest = SHA256.hash(data: try JCS.canonical(Data(request.utf8))).map { String(format: "%02x", $0) }.joined()
        return #"{"id":"g_2","status":"\#(status)","text":"desk may read tickets at desk.example","digest":"\#(digest)","request":\#(request),"vendor":"Desk","events":[]}"#
    }

    /// A connection approved with its key, asked for on Coach's card: the key is given on the key
    /// sheet, signed, never through a plain approve, which planque refuses. Then the card is
    /// approved as any other, and tafs cloud reads the grant, connected, and answers Coach itself.
    func testAKeyGivenOnItsSheetThenTheCoachCardIsAnsweredByTafsCloud() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[],"working":null}"#)
        await model.loadSetup()
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(try keyGrant(status: "pending"))]}"#)
        await model.refreshConnections()
        let grant = try XCTUnwrap(model.grants.first)
        XCTAssertTrue(grant.takesKey)
        XCTAssertTrue(SetupApproval.takesKeyHere(grant), "not connected yet: the card opens the key sheet")
        XCTAssertEqual(ConnectApprovalSheet.host(of: grant), "desk.example", "the host the key is used with, as the sheet says it")
        let card = try SetupTests.component(#"{"type":"approval","id":"connect-desk","grant":"g_2"}"#)

        // planque refuses the key: the sheet says why, and nothing reaches tafs cloud or the card.
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_2/key"] = (422, #"{"error":"the key was refused by desk.example"}"#)
        StubProtocol.sent = []
        var given = await model.giveKey(grantID: grant.id, shown: grant.digest, key: "desk_wrong")
        XCTAssertFalse(given)
        XCTAssertNotNil(model.lastError, "why, on the sheet")
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/connect-desk/approval").isEmpty)
        XCTAssertFalse(model.isAnswered(card))

        // The right key: planque takes it and connects, and the list says so when read again.
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_2/key"] = (200, try keyGrant(status: "connected"))
        StubProtocol.thenRespond["POST /v1/accounts/t_01/grants/g_2/key"] = [
            "GET /v1/accounts/t_01/grants": (200, #"{"grants":[\#(try keyGrant(status: "connected"))]}"#),
        ]
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/connect-desk/approval"] = (200, #"{"outcome":"answered","answer":"already approved: Desk is connected","note":"Already approved","session":"s1","run":"r1"}"#)
        StubProtocol.sent = []
        signer.prompts = []
        given = await model.giveKey(grantID: grant.id, shown: grant.digest, key: " desk_live_secret_123\n")
        XCTAssertTrue(given)
        let sentKey = try XCTUnwrap(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_2/key").first)
        XCTAssertEqual(sentKey.value(forHTTPHeaderField: PlanqueClient.keyHeader), "desk_live_secret_123", "the key, trimmed, in its header")
        XCTAssertNotNil(sentKey.value(forHTTPHeaderField: "Planque-Device-Signature"), "signed by this phone")
        XCTAssertEqual(signer.prompts.count, 1, "one Face ID, for the key")
        XCTAssertTrue(sent("POST", "planque.test", "/v1/accounts/t_01/grants/g_2/approve").isEmpty, "never a plain approve")
        XCTAssertFalse(SetupApproval.takesKeyHere(model.grants.first), "connected: the card is approved as any other")

        // What the sheet does once the key is given: the card is approved, with what it showed, and
        // tafs cloud answers Coach. The key is in nothing tafs cloud was sent.
        await model.approve(card, shown: grant.digest, shownDraft: nil)
        let asked = try XCTUnwrap(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/connect-desk/approval").first)
        XCTAssertEqual(body(asked)["shown_digest"] as? String, grant.digest)
        for request in StubProtocol.sent where request.url?.host == "cloud.test" {
            XCTAssertFalse(String(data: request.httpBody ?? Data(), encoding: .utf8)?.contains("desk_live_secret_123") ?? false, "the key never reaches tafs cloud")
            XCTAssertNil(request.value(forHTTPHeaderField: PlanqueClient.keyHeader))
        }
        XCTAssertEqual(model.cardNotes["connect-desk"], AppModel.alreadyApproved)
        XCTAssertTrue(model.isAnswered(card))
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/connect-desk/answer").isEmpty, "the phone never answers the card")
    }

    /// Coach's chat holds no field for a secret: a key is given on its own sheet, never typed
    /// where it reads as handing it to Coach. The chat's file has no secure field and never
    /// names the key's field; the sheet's file has both.
    func testCoachsChatHasNoFieldForAKey() throws {
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let chat = try String(contentsOf: views.appendingPathComponent("SetupChatView.swift"), encoding: .utf8)
        for line in chat.components(separatedBy: "\n") where line.contains("DriveField(") {
            XCTAssertFalse(line.contains(".secure") || line.contains("secret: true"), "a secret field in Coach's chat: \(line.trimmingCharacters(in: .whitespaces))")
        }
        XCTAssertFalse(chat.contains("Words.Connect.key,"), "the key's field is drawn in Coach's chat")
        XCTAssertTrue(chat.contains("ConnectApprovalSheet(start: .init(grant: grant.id, needsKey: true)"), "the card opens the key sheet")
        XCTAssertTrue(chat.contains(".fullScreenCover(isPresented: $givingKey)"), "full screen, outside the chat")
        let sheet = try String(contentsOf: views.appendingPathComponent("ConnectAppsView.swift"), encoding: .utf8)
        XCTAssertTrue(sheet.contains("Words.Connect.keyGoesTo(host:"), "the sheet says where the key goes, and the host it is sent to")
    }

    /// Only a connection that takes a key, and isn't connected yet, opens the key sheet from Coach's card.
    func testOnlyAKeyConnectionNotYetConnectedTakesItsKeyOnTheCard() throws {
        let plain = try KIFFClient.decoder.decode(PlanqueClient.Grant.self, from: Data(PlanqueTests.grantJSONFor(status: "pending").utf8))
        XCTAssertFalse(SetupApproval.takesKeyHere(plain))
        XCTAssertFalse(SetupApproval.takesKeyHere(nil))
        let pending = try KIFFClient.decoder.decode(PlanqueClient.Grant.self, from: Data(try keyGrant(status: "pending").utf8))
        XCTAssertTrue(SetupApproval.takesKeyHere(pending))
        let connected = try KIFFClient.decoder.decode(PlanqueClient.Grant.self, from: Data(try keyGrant(status: "connected").utf8))
        XCTAssertFalse(SetupApproval.takesKeyHere(connected))
    }

    /// An approved card folds to a line that says what was signed: with a Card, the Card's own
    /// lines from the draft this phone read, and its name also when it was approved earlier.
    /// Never the connection's words for its key. A declined card draws no Card under it.
    func testAFoldedApprovalShowsTheCardThatWasSigned() throws {
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let file = try String(contentsOf: views.appendingPathComponent("SetupChatView.swift"), encoding: .utf8)
        XCTAssertTrue(file.contains("detail: state == .done ? signedCardLines : [])"), "only an approved card, never a declined one")
        let from = try XCTUnwrap(file.range(of: "private var signedCard: KIFFClient.AgentDraft? {"))
        let to = try XCTUnwrap(file.range(of: "private func outcome("))
        let card = file[from.lowerBound..<to.lowerBound]
        XCTAssertTrue(card.contains("model.setupDrafts[$0]"), "the draft this phone read")
        XCTAssertTrue(card.contains("draft.signed"), "only once KIFF took the signature")
        XCTAssertTrue(card.contains("draft.noTools != true"), "a card with no Card draws none")
        XCTAssertFalse(card.contains("grant"), "never the connection's words")
        XCTAssertTrue(file.contains("private var signedCardLines: [String] { signedCard?.lines ?? [] }"), "KIFF's own lines for it")
        // The signed Card is named first, before Coach's title, also when it was approved earlier.
        XCTAssertTrue(file.contains("let signed = state == .done ? signedCard?.cardTitle : nil"))
        XCTAssertTrue(file.contains("· \\(signed ?? title.flatMap"), "approved earlier: the Card, before Coach's title and the vendor")
        XCTAssertTrue(file.contains("if let signed { return Words.Coach.Answer.approvedTitle(title: \"\\(signed)\") }"))
        func draft(_ status: String) throws -> KIFFClient.AgentDraft {
            try KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: Data(#"{"id":"d1","agent_id":"a1","status":"\#(status)","version":"v1"}"#.utf8))
        }
        XCTAssertTrue(try draft("confirmed").signed)
        XCTAssertTrue(try draft("claimed").signed, "its key claimed since: still signed")
        for status in ["draft", "confirming", "failed", "discarded", "rolling_back"] {
            XCTAssertFalse(try draft(status).signed, status)
        }

        let line = OutcomeLine(text: "Approved", detail: ["Read invoices: up to 1,000 a day"])
        XCTAssertEqual(line.detail, ["Read invoices: up to 1,000 a day"])
        XCTAssertTrue(OutcomeLine(text: "Declined").detail.isEmpty, "the line alone, as before")
    }

    /// A confirm that agrees to rules (`agrees`) offers its options only under that rules notice, drawn above it in the
    /// same conversation with words: never with no notice, an empty one, another conversation's, one shown after it, or a
    /// card of another kind under that id. A confirm that agrees to nothing is drawn as before.
    /// Agree under a rules notice stands only when the notice carries a `rules` list and has a non-blank row for each rule,
    /// and at least one, as tafs cloud checks at Agree: so the 5 Dec notice (one lead-in row over two rules) holds it back.
    /// A notice served as before (no `cards`, the seat's switch off): today's check stands, a row of its text for each rule.
    func testAgreeStandsOnlyWithARowForEachRule() throws {
        let t0 = Date(timeIntervalSince1970: 1_800_000_000)
        let options = #""options":[{"value":"agree","label":"Agree"},{"value":"change","label":"Change something"}]"#
        let confirm = ShownComponent(firstAt: t0.addingTimeInterval(10), session: "s1", run: "r1",
                                     component: try SetupTests.component(#"{"type":"confirm","id":"agree-1","agreeable":true,"agrees":"rules-1","# + options + "}"))
        func agrees(text: String, rules: String?) throws -> Bool {
            let rulesPart = rules.map { #","rules":"# + $0 } ?? ""
            let notice = ShownComponent(firstAt: t0.addingTimeInterval(5), session: "s1", run: "r1",
                                        component: try SetupTests.component(#"{"type":"notice","id":"rules-1","text":"# + text + rulesPart + "}"))
            var thread = SetupThread()
            thread.components = [notice, confirm]
            return thread.mayAgree(confirm)
        }
        let two = #"[{"tool":"browse_pay"},{"tool":"door_send"}]"#
        XCTAssertFalse(try agrees(text: #""Its rules are below.""#, rules: two), "one row over two rules")
        XCTAssertTrue(try agrees(text: #""Buys: asks you each time\nSends mail: asks you each time""#, rules: two), "a row for each rule")
        XCTAssertTrue(try agrees(text: #""Buys: asks you each time\r\nSends mail: asks you each time""#, rules: two), "rows written with \\r\\n")
        XCTAssertFalse(try agrees(text: #""Buys: asks you each time\n \n\n""#, rules: two), "blank rows aren't rules")
        XCTAssertFalse(try agrees(text: #""Buys: asks you each time\n\u200b""#, rules: two), "a row that draws nothing isn't a rule")
        XCTAssertFalse(try agrees(text: #""\u2060\ufeff""#, rules: "[]"), "nor is it the one readable row")
        XCTAssertTrue(try agrees(text: #""It uses no tools.""#, rules: "[]"), "rules: [] needs one readable row")
        XCTAssertFalse(try agrees(text: #"" \n""#, rules: "[]"), "and none isn't enough")
        for rules in [nil, #""two""#, "{}"] as [String?] {
            XCTAssertFalse(try agrees(text: #""Buys: asks you each time""#, rules: rules), rules ?? "no rules list")
        }
    }

    /// The rows agreed to are KIFF's, never Coach's text (the seat): Agree stands only when KIFF worded every Card the
    /// notice's rules make, with no `lines_error`. Coach's text, however many rows it has, never stands in for them.
    func testAgreeStandsOnlyOnKIFFsRowsForEveryCard() throws {
        let t0 = Date(timeIntervalSince1970: 1_800_000_000)
        let options = #""options":[{"value":"agree","label":"Agree"},{"value":"change","label":"Change something"}]"#
        let confirm = ShownComponent(firstAt: t0.addingTimeInterval(10), session: "s1", run: "r1",
                                     component: try SetupTests.component(#"{"type":"confirm","id":"agree-1","agreeable":true,"agrees":"rules-1","# + options + "}"))
        func agrees(_ rest: String) throws -> Bool {
            let notice = ShownComponent(firstAt: t0.addingTimeInterval(5), session: "s1", run: "r1",
                                        component: try SetupTests.component(#"{"type":"notice","id":"rules-1","text":"Its rules are below.""# + rest + "}"))
            var thread = SetupThread()
            thread.components = [notice, confirm]
            return thread.mayAgree(confirm)
        }
        let rules = #","rules":[{"tool":"browse_pay"},{"tool":"door_send"}]"#
        let worded = #","cards":[{"id":"c1","rule":0,"lines":["Buys: asks you each time"]},{"id":"c2","rule":1,"lines":["Sends mail: asks you each time"]}],"rows_digest":"d1""#
        XCTAssertTrue(try agrees(rules + worded), "KIFF worded every Card")
        XCTAssertFalse(try agrees(worded), "rows with no rules list aren't a rules notice's: no Agree")
        XCTAssertFalse(try agrees(rules), "no Cards and a lead-in of one row: today's check holds it back")
        XCTAssertFalse(try agrees(rules + #","cards":[]"#), "no Cards")
        XCTAssertFalse(try agrees(rules + #","cards":[{"id":"c1","lines":["Buys: asks you each time"]},{"id":"c2","lines":[" "]}]"#), "a Card KIFF left blank")
        XCTAssertFalse(try agrees(rules + #","cards":[{"id":"c1","lines":["Buys: asks you each time"]},{"id":"c2"}]"#), "a Card with no lines")
        XCTAssertFalse(try agrees(rules + worded + #","lines_error":"kiff_unavailable""#), "KIFF couldn't word them")
        XCTAssertFalse(try agrees(rules + worded.replacingOccurrences(of: #","rows_digest":"d1""#, with: "")), "no digest of the rows to agree to")
    }

    /// tafs cloud's verdict on the confirm (`agreeable`, served on every confirm that asks for an Agree) is a lock of its
    /// own: where it says no, no Agree is offered, however well this phone drew the rows. Where it says yes, this phone's
    /// own check still holds (no Agree over rows it couldn't draw). One that isn't a Boolean leaves the card readable and
    /// offers no Agree; only an older tafs cloud that sends none leaves this phone's check alone.
    func testTafsCloudsAgreeableIsALockOfItsOwn() throws {
        let t0 = Date(timeIntervalSince1970: 1_800_000_000)
        let options = #""options":[{"value":"agree","label":"Agree"},{"value":"change","label":"Change something"}]"#
        let worded = #","rules":[{"tool":"browse_pay","title":"Buys"}],"cards":[{"id":"c1","rule":0,"lines":["Buys: asks you each time"]}],"rows_digest":"d1""#
        func agrees(_ verdict: String, notice rest: String = worded) throws -> Bool {
            let confirm = ShownComponent(firstAt: t0.addingTimeInterval(10), session: "s1", run: "r1",
                                         component: try SetupTests.component(#"{"type":"confirm","id":"agree-1","agrees":"rules-1","# + options + verdict + "}"))
            let notice = ShownComponent(firstAt: t0.addingTimeInterval(5), session: "s1", run: "r1",
                                        component: try SetupTests.component(#"{"type":"notice","id":"rules-1","text":"Its rules are below.""# + rest + "}"))
            var thread = SetupThread()
            thread.components = [notice, confirm]
            return thread.mayAgree(confirm)
        }
        XCTAssertTrue(try agrees(#","agreeable":true"#), "tafs cloud takes it, and the rows are drawn")
        XCTAssertFalse(try agrees(#","agreeable":false"#), "tafs cloud says no: no Agree, rows or not")
        XCTAssertFalse(try agrees(#","agreeable":true"#, notice: #","rules":[{"tool":"browse_pay"}],"lines_error":"preview""#), "tafs cloud's yes never stands over rows this phone couldn't draw")
        XCTAssertFalse(try agrees(""), "no verdict from tafs cloud: no Agree, as on Android")
        XCTAssertFalse(try agrees(#","agreeable":null"#), "a null verdict: no Agree")
        XCTAssertEqual(try SetupTests.component(#"{"type":"confirm","id":"x","agreeable":"yes"}"#).agreeable, nil, "not a Boolean: the card still reads")
        XCTAssertFalse(try agrees(#","agreeable":"yes""#), "a verdict that doesn't read offers no Agree")
    }

    /// KIFF's rows and their rule's heading are drawn as served words are (`TafsCloud.Handling.shown`): no direction mark
    /// and no character that draws nothing; a line left with nothing is dropped.
    func testARulesHeadingIsDrawnWithoutDirectionMarks() throws {
        let notice = try SetupTests.component(#"{"type":"notice","id":"r","text":"Its rules.","rules":[{"title":"Refunds\u202e\u200b"}],"cards":[{"id":"c1","rule":0,"lines":["Refunds:\u2060 asks you each time","\u200b\ufeff"]}],"rows_digest":"d1"}"#)
        XCTAssertEqual(notice.agreeableRows?.first?.title, "Refunds", "direction marks and characters that draw nothing are out")
        XCTAssertEqual(notice.agreeableRows?.first?.rows, [["Refunds: asks you each time"]], "a line of only hidden characters is dropped")
    }

    /// KIFF's rows are drawn under each rule's heading, in the rules' order, then the Cards under no rule (or a rule the
    /// notice lacks) with no heading; every Card served once. A held-and-refused pair sits under its one rule.
    /// An Agree over KIFF's rows carries a fresh signed read of planque's grants (docs/coach.md, the rows): tafs cloud
    /// rebuilds the rows from it, and an Agree without it is `rows_none`. Only an Agree carries it; another answer never.
    func testAnAgreeOverKIFFsRowsCarriesThisPhonesPlanqueReadAndNoOtherAnswerDoes() async throws {
        let model = await model(signer: FaceIDSigner())
        model.planqueSetUp(for: "t_01")
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[]}"#)
        let notice = #"{"type":"notice","id":"rules-1","text":"Its rules are below.","rules":[{"tool":"browse_pay","title":"Buys"}],"cards":[{"id":"c1","rule":0,"lines":["Buys: asks you each time"]}],"rows_digest":"d1"}"#
        // A notice served as before (no rows): its Agree goes with neither the digest nor the proof.
        let plain = #"{"type":"notice","id":"rules-2","text":"Buys: asks you each time","rules":[{"tool":"browse_pay"}]}"#
        let plainAgree = #"{"type":"confirm","id":"agree-2","agreeable":true,"agrees":"rules-2","options":[{"value":"agree","label":"Agree"}]}"#
        let confirm = #"{"type":"confirm","id":"agree-1","agreeable":true,"agrees":"rules-1","options":[{"value":"agree","label":"Agree"},{"value":"change","label":"Change something"}]}"#
        let which = #"{"type":"confirm","id":"which","text":"Which account?","options":[{"value":"live","label":"Live"}]}"#
        let shown = { (seq: Int, at: String, component: String) in
            #"{"at":"2026-10-31T10:00:\#(at).000Z","session":"s1","run":"r1","seq":\#(seq),"key":"k\#(seq)","component":\#(component)}"#
        }
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":["# + shown(1, "05", notice) + ","
            + shown(2, "10", confirm) + "," + shown(3, "15", which) + "," + shown(4, "20", plain) + "," + shown(5, "25", plainAgree) + "]}")
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/agree-1/answer"] = (200, #"{"session":"s1","run":"r1","status":"RUNNING"}"#)
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/which/answer"] = (200, #"{"session":"s1","run":"r1","status":"RUNNING"}"#)
        StubProtocol.responses["POST /v1/tafs/taf-setup/components/agree-2/answer"] = (200, #"{"session":"s1","run":"r1","status":"RUNNING"}"#)
        await model.loadSetup()
        let agree = try XCTUnwrap(model.setupThread.components.first { $0.component.id == "agree-1" }?.component)
        let other = try XCTUnwrap(model.setupThread.components.first { $0.component.id == "which" }?.component)
        StubProtocol.sent = []

        await model.answer(agree, "agree")
        let agreed = try XCTUnwrap(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/agree-1/answer").last)
        XCTAssertEqual(body(agreed)["rows_digest"] as? String, "d1", "the rows drawn")
        XCTAssertTrue(agreed.value(forHTTPHeaderField: "Planque-Device-Signature")?.hasPrefix("t=") ?? false, "this phone's planque read")

        await model.answer(other, "live")
        let answered = try XCTUnwrap(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/which/answer").last)
        XCTAssertNil(answered.value(forHTTPHeaderField: "Planque-Device-Signature"), "only an Agree carries it")
        XCTAssertNil(body(answered)["rows_digest"])

        let plainShown = try XCTUnwrap(model.setupThread.components.first { $0.component.id == "agree-2" }?.component)
        await model.answer(plainShown, "agree")
        let plainSent = try XCTUnwrap(sent("POST", "cloud.test", "/v1/tafs/taf-setup/components/agree-2/answer").last)
        XCTAssertNil(plainSent.value(forHTTPHeaderField: "Planque-Device-Signature"), "no rows, no proof, as on Android")
        XCTAssertNil(body(plainSent)["rows_digest"])
        Keychain.delete(AppModel.planqueAccount)
    }

    func testANoticesRowsGoUnderTheirRules() throws {
        let notice = try SetupTests.component(#"""
        {"type":"notice","id":"rules-1","text":"Its rules are below.","rules":[{"tool":"browse_pay","title":"Buys"},{"tool":"door_send","title":"Sends mail"}],
         "cards":[{"id":"c3","lines":["Looks up a payment"]},{"id":"c2","rule":1,"lines":["Sends mail: asks you each time"]},
                  {"id":"c1","rule":0,"lines":["Buys up to €5: on its own"]},{"id":"c1b","rule":0,"lines":["Buys over €5: refused"]},
                  {"id":"c9","rule":7,"lines":["Fills a form"]}],"rows_digest":"d1"}
        """#)
        XCTAssertEqual(notice.agreeableRows, [
            .init(title: "Buys", rows: [["Buys up to €5: on its own"], ["Buys over €5: refused"]]),
            .init(title: "Sends mail", rows: [["Sends mail: asks you each time"]]),
            .init(title: nil, rows: [["Looks up a payment"], ["Fills a form"]]),
        ])
    }

    func testAConfirmThatAgreesToRulesNeedsItsNoticeDrawnAbove() throws {
        let t0 = Date(timeIntervalSince1970: 1_800_000_000)
        func shown(_ json: String, _ at: TimeInterval, session: String = "s1") throws -> ShownComponent {
            ShownComponent(firstAt: t0.addingTimeInterval(at), session: session, run: "r1", component: try SetupTests.component(json))
        }
        let options = #""options":[{"value":"agree","label":"Agree"},{"value":"change","label":"Change something"}]"#
        let confirm = try shown(#"{"type":"confirm","id":"agree-1","agreeable":true,"agrees":"rules-1","text":"Do you agree to these rules?","# + options + "}", 10)
        XCTAssertEqual(confirm.component.agrees, "rules-1")
        let words = #""text":"Its rules","rules":[{"tool":"browse_pay"}],"cards":[{"id":"c1","lines":["At most 3 purchases a day"],"rule":0}],"rows_digest":"d1""#
        var thread = SetupThread()
        let cases: [(String, [ShownComponent])] = [
            ("no notice", [confirm]),
            ("a notice with no words", [try shown(#"{"type":"notice","id":"rules-1","title":"Its rules","text":"  "}"#, 5), confirm]),
            ("another conversation's notice", [try shown(#"{"type":"notice","id":"rules-1","# + words + "}", 5, session: "s2"), confirm]),
            ("a notice shown after it", [try shown(#"{"type":"notice","id":"rules-1","# + words + "}", 20), confirm]),
            ("another kind of card under that id", [try shown(#"{"type":"confirm","id":"rules-1","# + words + "}", 5), confirm]),
        ]
        for (why, components) in cases {
            thread.components = components
            XCTAssertFalse(thread.mayAgree(confirm), why)
        }
        thread.components = [try shown(#"{"type":"notice","id":"rules-1","title":"Its rules","# + words + "}", 5), confirm]
        XCTAssertTrue(thread.mayAgree(confirm), "under its notice, with words")
        // Coach shows the id again with no words: the newest notice is judged, as tafs cloud judges it, never an older one.
        let emptyAgain = try shown(#"{"type":"notice","id":"rules-1","title":"Its rules","text":""}"#, 8)
        thread.components = [try shown(#"{"type":"notice","id":"rules-1","# + words + "}", 5), emptyAgain, confirm]
        XCTAssertFalse(thread.mayAgree(confirm), "an older notice with words never stands in for a newer one without")
        thread.components = [try shown(#"{"type":"notice","id":"rules-1","text":""}"#, 5), try shown(#"{"type":"notice","id":"rules-1","# + words + "}", 8), confirm]
        XCTAssertTrue(thread.mayAgree(confirm), "the newest notice, with words")
        let sameTime = try shown(#"{"type":"notice","id":"rules-1","text":" "}"#, 5)
        thread.components = [try shown(#"{"type":"notice","id":"rules-1","# + words + "}", 5), sameTime, confirm]
        XCTAssertFalse(thread.mayAgree(confirm), "at the same time, the later card in the thread is the newer")
        thread.components = [try shown(#"{"type":"notice","id":"rules-1","title":"Its rules","# + words + "}", 5), confirm]
        XCTAssertTrue(thread.mayOffer("agree", on: confirm), "under its notice, with words")
        XCTAssertTrue(thread.mayOffer("change", on: confirm))
        // An `agree` is never offered without its notice, even on a confirm that names none: the other options are.
        let plain = try shown(#"{"type":"confirm","id":"c2","text":"Go on?","# + options + "}", 30)
        XCTAssertNil(plain.component.agrees)
        XCTAssertTrue(thread.mayAgree(plain), "a confirm that agrees to nothing is drawn as before")
        XCTAssertFalse(thread.mayOffer("agree", on: plain), "no Agree on a confirm that names no rules notice")
        XCTAssertTrue(thread.mayOffer("change", on: plain))
        thread.components = [confirm]
        XCTAssertFalse(thread.mayOffer("agree", on: confirm), "no Agree when its notice is missing")
        XCTAssertTrue(thread.mayOffer("change", on: confirm), "its other options stay, so the owner can get out of the card")
    }

    /// Coach shows the rules again under the same id once they change, then the confirm that agrees to them: the notice
    /// moves to its new time, so it's drawn right above that confirm and its Agree, never far up the thread. A notice shown
    /// again with the same words, or any other card shown again, stays where it first appeared.
    func testARulesNoticeShownAgainWithOtherWordsMovesToItsNewTime() throws {
        func at(_ s: Int) -> Date { Date(timeIntervalSince1970: 1_800_000_000 + Double(s)) }
        let first = try SetupTests.component(#"{"type":"notice","id":"rules-1","text":"At most €50 a purchase","rules":[{"tool":"browse_pay"}],"cards":[{"id":"c1","lines":["Buys: asks you each time"],"rule":0}],"rows_digest":"d1"}"#)
        let again = try SetupTests.component(#"{"type":"notice","id":"rules-1","text":"At most €5 a purchase","rules":[{"tool":"browse_pay"}],"cards":[{"id":"c1","lines":["Buys: asks you each time"],"rule":0}],"rows_digest":"d1"}"#)
        let plan = try SetupTests.component(#"{"type":"steps","id":"plan","steps":[{"label":"Read","status":"done"}]}"#)
        let confirm = try SetupTests.component(#"{"type":"confirm","id":"agree-1","agreeable":true,"agrees":"rules-1","text":"Do you agree to these rules?","options":[{"value":"agree","label":"Agree"},{"value":"change","label":"Change something"}]}"#)
        let folded = SetupThread.fold([
            TafsCloud.Shown(at: at(1), session: "s1", run: "r1", component: first),
            TafsCloud.Shown(at: at(2), session: "s1", run: "r1", component: plan),
            TafsCloud.Shown(at: at(3), session: "s1", run: "r1", component: first),
            TafsCloud.Shown(at: at(4), session: "s1", run: "r1", component: plan),
            TafsCloud.Shown(at: at(9), session: "s1", run: "r2", component: again),
            TafsCloud.Shown(at: at(10), session: "s1", run: "r2", component: confirm),
        ])
        let notice = try XCTUnwrap(folded.first { $0.ref == "s1#rules-1" })
        XCTAssertEqual(notice.firstAt, at(9), "other words: drawn at the new time")
        XCTAssertEqual(notice.component.text, "At most €5 a purchase")
        XCTAssertEqual(folded.first { $0.ref == "s1#plan" }?.firstAt, at(2), "any other card shown again stays where it was")
        XCTAssertEqual(SetupThread.fold([
            TafsCloud.Shown(at: at(1), session: "s1", run: "r1", component: first),
            TafsCloud.Shown(at: at(3), session: "s1", run: "r1", component: first),
        ]).first?.firstAt, at(1), "the same words: it stays")
        var thread = SetupThread()
        thread.components = folded
        let shown = try XCTUnwrap(folded.first { $0.ref == "s1#agree-1" })
        XCTAssertTrue(thread.mayOffer("agree", on: shown), "its notice is the newest, right above it, with words")
        let items = thread.items.compactMap { item -> String? in if case .component(let c) = item { return c.ref }; return nil }
        XCTAssertEqual(Array(items.suffix(2)), ["s1#rules-1", "s1#agree-1"], "the rules are drawn right above the confirm")
    }

    /// Coach redrafts the rules before the owner answered and shows its confirm again, unanswered: the same key, so the
    /// same card, but it moves to its new time, under the rules shown again, and offers Agree there.
    func testARulesConfirmShownAgainUnansweredMovesUnderTheRulesShownAgain() throws {
        func at(_ s: Int) -> Date { Date(timeIntervalSince1970: 1_800_000_000 + Double(s)) }
        let first = try SetupTests.component(#"{"type":"notice","id":"rules-1","text":"At most €5 a purchase, 3 a day","rules":[{"tool":"browse_pay"}],"cards":[{"id":"c1","lines":["Buys: asks you each time"],"rule":0}],"rows_digest":"d1"}"#)
        let again = try SetupTests.component(#"{"type":"notice","id":"rules-1","text":"At most €5 a purchase and €15 a day","rules":[{"tool":"browse_pay"}],"cards":[{"id":"c1","lines":["Buys: asks you each time"],"rule":0}],"rows_digest":"d1"}"#)
        let confirm = try SetupTests.component(#"{"type":"confirm","id":"agree-1","agreeable":true,"agrees":"rules-1","waits":"owner","text":"Do you agree to these rules?","options":[{"value":"agree","label":"Agree"},{"value":"change","label":"Change something"}]}"#)
        for keyed in [true, false] {
            let folded = SetupThread.fold([
                TafsCloud.Shown(at: at(1), session: "s1", run: "r1", component: first, key: keyed ? "s1#rules-1" : nil),
                TafsCloud.Shown(at: at(2), session: "s1", run: "r1", component: confirm, key: keyed ? "s1#agree-1" : nil),
                TafsCloud.Shown(at: at(9), session: "s1", run: "r2", component: again, key: keyed ? "s1#rules-1" : nil),
                TafsCloud.Shown(at: at(10), session: "s1", run: "r2", component: confirm, key: keyed ? "s1#agree-1" : nil),
            ])
            XCTAssertEqual(folded.count, 2)
            let shown = try XCTUnwrap(folded.first { $0.component.id == "agree-1" })
            XCTAssertEqual(shown.firstAt, at(10), "the confirm moved to its new time")
            var thread = SetupThread()
            thread.components = folded
            XCTAssertTrue(thread.mayOffer("agree", on: shown), "under the rules shown again, with words")
        }
    }

    /// Run 1's retry, with tafs cloud's keys (`threadItems`: a card shown again after its earlier showing was answered is a
    /// new card, `<session>#<id>#1`): the old confirm answered "Change something", the rules shown again with other words,
    /// then the same confirm again. The new confirm waits at its own time, under the moved notice, with no answer of the
    /// old one's, and offers Agree; the old one keeps its answer.
    func testTheRetrysConfirmIsANewCardUnderTheRulesShownAgain() throws {
        func at(_ s: Int) -> Date { Date(timeIntervalSince1970: 1_800_000_000 + Double(s)) }
        let first = try SetupTests.component(#"{"type":"notice","id":"rules-1","text":"At most €5 a purchase, 3 a day","rules":[{"tool":"browse_pay"}],"cards":[{"id":"c1","lines":["Buys: asks you each time"],"rule":0}],"rows_digest":"d1"}"#)
        let again = try SetupTests.component(#"{"type":"notice","id":"rules-1","text":"At most €5 a purchase and €15 a day","rules":[{"tool":"browse_pay"}],"cards":[{"id":"c1","lines":["Buys: asks you each time"],"rule":0}],"rows_digest":"d1"}"#)
        let confirm = try SetupTests.component(#"{"type":"confirm","id":"agree-1","agreeable":true,"agrees":"rules-1","waits":"owner","text":"Do you agree to these rules?","options":[{"value":"agree","label":"Agree"},{"value":"change","label":"Change something"}]}"#)
        let changed = TafsCloud.CardAnswer(words: "Change something")
        let folded = SetupThread.fold([
            TafsCloud.Shown(at: at(1), session: "s1", run: "r1", component: first, key: "s1#rules-1"),
            TafsCloud.Shown(at: at(2), session: "s1", run: "r1", component: confirm, answer: changed, key: "s1#agree-1"),
            TafsCloud.Shown(at: at(9), session: "s1", run: "r2", component: again, key: "s1#rules-1"),
            TafsCloud.Shown(at: at(10), session: "s1", run: "r2", component: confirm, key: "s1#agree-1#1"),
        ])
        XCTAssertEqual(folded.map(\.ref), ["s1#rules-1", "s1#agree-1", "s1#agree-1#1"])
        let old = try XCTUnwrap(folded.first { $0.ref == "s1#agree-1" })
        let new = try XCTUnwrap(folded.first { $0.ref == "s1#agree-1#1" })
        XCTAssertNotNil(old.answer, "the old confirm keeps its answer")
        XCTAssertNil(new.answer, "the new one waits")
        XCTAssertEqual(new.firstAt, at(10))
        XCTAssertEqual(folded.first?.firstAt, at(9), "the rules moved to their new time")
        var thread = SetupThread()
        thread.components = folded
        XCTAssertTrue(thread.mayOffer("agree", on: new), "the newest notice, right above it, with words")
        XCTAssertFalse(thread.mayOffer("agree", on: old), "the old confirm is above the rules it would agree to")
    }

    /// A confirm that offers Agree and hides it says why (`hidesAgree`): its notice missing, empty, or none named. One that
    /// shows its Agree, or offers none, says nothing.
    func testAConfirmThatHidesItsAgreeSaysTheRulesDidntComeThrough() throws {
        func at(_ s: Int) -> Date { Date(timeIntervalSince1970: 1_800_000_000 + Double(s)) }
        func shown(_ json: String, _ t: Int) throws -> ShownComponent {
            ShownComponent(firstAt: at(t), session: "s1", run: "r1", component: try SetupTests.component(json))
        }
        let options = #""options":[{"value":"agree","label":"Agree"},{"value":"change","label":"Change something"}]"#
        let confirm = try shown(#"{"type":"confirm","id":"agree-1","agreeable":true,"agrees":"rules-1","text":"Do you agree to these rules?","#+options+"}", 10)
        let notice = try shown(#"{"type":"notice","id":"rules-1","text":"At most €5 a purchase","rules":[{"tool":"browse_pay"}],"cards":[{"id":"c1","lines":["Buys: asks you each time"],"rule":0}],"rows_digest":"d1"}"#, 5)
        let empty = try shown(#"{"type":"notice","id":"rules-1","text":"  "}"#, 5)
        let unnamed = try shown(#"{"type":"confirm","id":"agree-2","text":"Agree?","#+options+"}", 10)
        let plain = try shown(#"{"type":"confirm","id":"go","text":"Go on?","options":[{"value":"yes","label":"Yes"}]}"#, 10)
        var thread = SetupThread()
        thread.components = [notice, confirm]
        XCTAssertFalse(thread.hidesAgree(confirm), "under its notice, with words: Agree shows, nothing to say")
        thread.components = [confirm]
        XCTAssertTrue(thread.hidesAgree(confirm), "its notice missing")
        thread.components = [empty, confirm]
        XCTAssertTrue(thread.hidesAgree(confirm), "its notice empty")
        thread.components = [notice, unnamed]
        XCTAssertTrue(thread.hidesAgree(unnamed), "an Agree that names no notice")
        thread.components = [plain]
        XCTAssertFalse(thread.hidesAgree(plain), "a confirm that offers no Agree says nothing")
    }

    /// A rules notice as tafs cloud returns it, with `rules` entries carrying fields the app doesn't know (`title`,
    /// `currency`, `limits`), `lines` and `lang`, reads whole: the app never draws `rules` or `lines`, so nothing in them can
    /// keep the notice's `text` off the screen. Its confirm's `agrees` reads too.
    func testARulesNoticeReadsWholeWhateverItsRulesCarry() throws {
        let notice = try SetupTests.component(#"""
        {"type":"notice","id":"rules-1","tone":"info","title":"Its rules","text":"At most €5 a purchase (KIFF adds it)\nAt most 3 purchases a day (in its instructions)",
         "rules":[{"tool":"browse_pay","over":"ask","title":"Pay a checkout","currency":"EUR","limits":[{"quantity":"amount","window":"call","limit":500,"over":"ask"}]}],
         "lines":[{"text":"At most €5 a purchase","kept":"kiff","tools":["browse_pay"],"what":"per_purchase"}],"lang":"en","waits":"none","future_field":{"a":1}}
        """#)
        XCTAssertEqual(notice.type, .notice)
        XCTAssertEqual(notice.text, "At most €5 a purchase (KIFF adds it)\nAt most 3 purchases a day (in its instructions)")
        let confirm = try SetupTests.component(#"{"type":"confirm","id":"agree-1","agreeable":true,"agrees":"rules-1","waits":"owner","text":"Do you agree to these rules?","options":[{"value":"agree","label":"Agree"},{"value":"change","label":"Change something"}]}"#)
        XCTAssertEqual(confirm.agrees, "rules-1")
    }

    static func component(_ json: String) throws -> SetupComponent {
        try JSONDecoder().decode(SetupComponent.self, from: Data(json.utf8))
    }
}
