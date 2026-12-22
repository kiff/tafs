import XCTest
@testable import Tafs

/// Home with no taf leads with the jobs a taf can take, as tafs cloud lists them
/// (`GET /v1/recipes`, docs/ios-app.md): its line, the recipes by category, a sheet with the
/// recipe's Card, and one button that hands it to Coach. Every word is tafs cloud's.
@MainActor
final class HomeRecipesTests: XCTestCase {
    private static let setupJSON = #"{"id":"taf-setup","name":"Setup","job":"setup","kiff_agent":"setup","status":"active","next_run":null,"last_run":null}"#

    /// What tafs cloud answers for an account with no taf, in German: Home shown.
    private static let shown = #"""
    {"categories":[{"id":"money","title":"Geld"},{"id":"errands","title":"Erledigungen"},{"id":"customers","title":"Kunden"}],
     "recipes":[
      {"id":"refunds","title":"Erstattungen","category":"money","headline":"Erstattungen, ohne dass du sie abtippst","today":"Heute: jede einzeln, von Hand.","line":"Erstattet bis 40 EUR.","say":"Erstatte Kunden bis 40 EUR.",
       "card":{"allows":["Erstattungen bis 40 EUR"],"holds":["Erstattungen über 40 EUR"],"never":[]}},
      {"id":"orders","title":"Bestellungen","category":"customers","headline":"","today":"","line":"Beantwortet Fragen zu Bestellungen.","say":"Beantworte Fragen zu Bestellungen.",
       "card":{"allows":[],"holds":["Antworten an neue Kunden"],"never":["Preise ändern"]}}],
     "filtered":true,"shown":true,"suggestions":{"show":true,"reason":"","words":""},
     "home":{"shown":true,"words":"Was soll ein taf für dich übernehmen?"},
     "labels":{"allows":"Macht es selbst","holds":"Fragt dich zuerst","never":"Macht es nie","hand":"An Coach übergeben"}}
    """#

    /// What it answers once nothing is listed: Home's empty line alone.
    private static let notShown = #"""
    {"categories":[],"recipes":[],"filtered":true,"shown":false,"suggestions":{"show":true,"reason":"live_taf","words":"…"},
     "home":{"shown":false,"words":"Noch keine tafs. Verbinde eine App, um deinen ersten taf einzurichten."},
     "labels":{"allows":"Macht es selbst","holds":"Fragt dich zuerst","never":"Macht es nie","hand":"An Coach übergeben"}}
    """#

    private func model(signer: FaceIDSigner = FaceIDSigner(), recipes: String? = shown) async -> AppModel {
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
        let model = AppModel(signer: signer, kiff: kiff, cloud: cloud, planque: planque, vendorSignIn: StubVendor())
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":null}"#)
        StubProtocol.responses["GET /v1/me/devices"] = (200, #"{"devices":[{"id":"dev_phone01","this_device":true}]}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[]}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[]}"#)
        // This person may use Coach.
        StubProtocol.responses["GET /v1/me/access"] = (200, #"{"agents":{"setup":{"use":true,"oversee":true,"manage":true,"groups":[]}}}"#)
        if let recipes { StubProtocol.responses["GET /v1/recipes"] = (200, recipes) }
        await model.useSession("kiff_dev_x", tenant: "t_01")
        await model.refreshPeople()
        await model.loadRecipes()
        // This phone can approve, unless a test says otherwise.
        model.readApprovalReadiness = { .ready }
        model.checkApprovalReadiness()
        return model
    }

    private func body(_ request: URLRequest?) -> [String: Any] {
        guard let data = request?.httpBody, let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return [:] }
        return json
    }

    private func sent(_ method: String, _ host: String, _ path: String) -> [URLRequest] {
        StubProtocol.sent.filter { $0.httpMethod == method && $0.url?.host == host && $0.url?.path == path }
    }

    /// What Start answers, as SetupTests has it.
    private func serveStart() {
        StubProtocol.responses["POST /v1/keys"] = (201, #"{"id":"key_c","plaintext":"kiff_live_connector","roles":["connector"]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/enrolment"] = (201, #"{"tenant":"t_01","device":"ab12","kept":true}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts"] = (201, #"{"id":"drf_s","agent_id":"setup","status":"confirmed","version":"v1","claim_secret":"kiff_claim_x","no_tools":true,"cards":[]}"#)
        StubProtocol.responses["POST /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages/stream"] = (200, """
        event: session
        data: {"session":"s1","new_session":true}

        event: text
        data: {"text":"Gern."}

        event: end
        data: {"status":"COMPLETED","stop":"answered"}


        """)
    }

    /// The read carries Home's line, the sheet's labels, and each recipe's headline, what it
    /// costs today and its Card; a tafs cloud from before them still reads, with none.
    func testTheRecipesReadCarriesHomeTheLabelsAndEachRecipesCard() throws {
        let read = try JSONDecoder().decode(TafsCloud.Recipes.self, from: Data(Self.shown.utf8))
        XCTAssertEqual(read.home, TafsCloud.Recipes.Home(shown: true, words: "Was soll ein taf für dich übernehmen?"))
        XCTAssertEqual(read.labels, TafsCloud.Recipes.Labels(allows: "Macht es selbst", holds: "Fragt dich zuerst", never: "Macht es nie", hand: "An Coach übergeben"))
        let refunds = try XCTUnwrap(read.recipes.first)
        XCTAssertEqual(refunds.headline, "Erstattungen, ohne dass du sie abtippst")
        XCTAssertEqual(refunds.today, "Heute: jede einzeln, von Hand.")
        XCTAssertEqual(refunds.card, TafsCloud.Recipes.Card(allows: ["Erstattungen bis 40 EUR"], holds: ["Erstattungen über 40 EUR"], never: []))
        // The problem it ends leads; a recipe with no headline leads with its title.
        XCTAssertEqual(refunds.lead, "Erstattungen, ohne dass du sie abtippst")
        XCTAssertEqual(read.recipes[1].lead, "Bestellungen")
        // Coach's start list names each job as the gallery and Home do, never by its title alone.
        XCTAssertEqual(SetupChatView.recipeName(refunds), "Erstattungen, ohne dass du sie abtippst")
        XCTAssertEqual(SetupChatView.recipeName(read.recipes[1]), "Bestellungen")

        let old = try JSONDecoder().decode(TafsCloud.Recipes.self, from: Data(#"{"categories":[{"id":"money","title":"Money"}],"recipes":[{"id":"refunds","title":"Refunds","category":"money","line":"Refunds up to 40 EUR.","say":"Refund customers."}],"shown":true}"#.utf8))
        XCTAssertNil(old.home)
        XCTAssertNil(old.labels)
        XCTAssertEqual(old.recipes.first?.card, TafsCloud.Recipes.Card())
        XCTAssertFalse(old.homeListsRecipes, "nothing says to list them on Home")
        XCTAssertNil(old.homeWords)
        XCTAssertNil(old.handWords)
    }

    /// Home with no taf lists the recipes where tafs cloud says so, under its line, by
    /// category in its order, a category with none left out; a category picked narrows the
    /// list, and one that's no longer listed narrows nothing.
    func testHomeWithNoTafListsTheRecipesWhereTafsCloudSaysSo() async throws {
        let model = await model()
        XCTAssertTrue(model.listLoaded)
        XCTAssertTrue(model.tafs.isEmpty)
        XCTAssertTrue(model.homeListsRecipes)
        let recipes = try XCTUnwrap(model.recipes)
        XCTAssertEqual(recipes.homeWords, "Was soll ein taf für dich übernehmen?")
        XCTAssertEqual(recipes.groups(picked: nil).map(\.category.title), ["Geld", "Kunden"])
        XCTAssertEqual(recipes.groups(picked: "customers").map { $0.recipes.map(\.id) }, [["orders"]])
        XCTAssertEqual(recipes.groups(picked: "gone").map(\.category.id), ["money", "customers"])
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Where tafs cloud doesn't show them, Home has its empty line alone, in tafs cloud's
    /// words; and with nothing read, nothing of tafs cloud's is shown at all.
    func testHomeNotShownIsTafsCloudsLineAlone() async throws {
        let model = await model(recipes: Self.notShown)
        XCTAssertFalse(model.homeListsRecipes)
        XCTAssertEqual(model.recipes?.homeWords, "Noch keine tafs. Verbinde eine App, um deinen ersten taf einzurichten.")
        XCTAssertTrue(model.recipes?.byCategory.isEmpty ?? false)

        // `home.shown` with no recipe to list, or without the sheet's words, lists none.
        var none = try JSONDecoder().decode(TafsCloud.Recipes.self, from: Data(Self.shown.utf8))
        none.recipes = []
        XCTAssertFalse(none.homeListsRecipes)
        var unlabelled = try JSONDecoder().decode(TafsCloud.Recipes.self, from: Data(Self.shown.utf8))
        unlabelled.labels = nil
        XCTAssertFalse(unlabelled.homeListsRecipes)

        // Not read: the app falls back to its own line, and lists nothing.
        let unread = await self.model(recipes: nil)
        XCTAssertNil(unread.recipes)
        XCTAssertFalse(unread.homeListsRecipes)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Home is the gallery for a new account (kiff/tafs#860): "Say it in your own words" leads
    /// its list, in tafs cloud's words, for someone who may use Coach, and opens Coach with
    /// nothing in its box. It leads Home's empty line too, and the "Connect an app" row is gone.
    func testSayItInYourOwnWordsLeadsHomeAndConnectAnAppIsGone() throws {
        let words = #""own_words":{"title":"Sag es mit deinen Worten","line":"Coach baut den taf mit dir."}"#
        let led = try JSONDecoder().decode(TafsCloud.Recipes.self, from: Data(Self.shown.replacingOccurrences(
            of: #""home":{"shown":true,"#, with: #""home":{"shown":true,\#(words),"#).utf8))
        XCTAssertEqual(led.homeOwnWords, TafsCloud.Recipes.Home.OwnWords(title: "Sag es mit deinen Worten", line: "Coach baut den taf mit dir."))
        XCTAssertTrue(led.homeListsRecipes)
        let empty = try JSONDecoder().decode(TafsCloud.Recipes.self, from: Data(Self.notShown.replacingOccurrences(
            of: #""home":{"shown":false,"#, with: #""home":{"shown":false,\#(words),"#).utf8))
        XCTAssertEqual(empty.homeOwnWords?.title, "Sag es mit deinen Worten", "with no job listed too")
        // Not sent (someone who doesn't manage tafs, or a tafs cloud from before it), or with no
        // title: no row.
        let none = try JSONDecoder().decode(TafsCloud.Recipes.self, from: Data(Self.shown.utf8))
        XCTAssertNil(none.homeOwnWords)
        let untitled = try JSONDecoder().decode(TafsCloud.Recipes.self, from: Data(Self.shown.replacingOccurrences(
            of: #""home":{"shown":true,"#, with: #""home":{"shown":true,"own_words":{"title":" ","line":"x"},"#).utf8))
        XCTAssertNil(untitled.homeOwnWords)
        XCTAssertTrue(untitled.homeListsRecipes, "the jobs still list")

        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        func source(_ file: String) throws -> String { try String(contentsOf: views.appendingPathComponent(file), encoding: .utf8) }
        let list = try source("HomeRecipes.swift")
        let row = try XCTUnwrap(list.range(of: "OwnWordsRow(title: own.title, line: own.line, action: ownWords)"))
        let jobs = try XCTUnwrap(list.range(of: "let all = recipes.byCategory"))
        XCTAssertLessThan(row.lowerBound, jobs.lowerBound, "first, above the jobs")
        let home = try source("HomeView.swift")
        XCTAssertTrue(home.contains("model.mayUseCoach ? { model.startNewTaf() } : nil"))
        XCTAssertTrue(home.contains("HomeRecipes(recipes: recipes, logo: { model.cloud.logoURL($0) }, ownWords: ownWords)"))
        XCTAssertTrue(home.contains("if let ownWords, let own = model.recipes?.homeOwnWords {"), "Home's empty line leads to Coach too")
        XCTAssertTrue(try source("HomeSplitView.swift").contains("ownWords: model.mayUseCoach ? { model.startNewTaf() } : nil"))
        for file in ["HomeView.swift", "HomeSplitView.swift"] {
            XCTAssertFalse(try source(file).contains("Words.Home.connectTool)"), "\(file): the Connect an app row is gone")
        }
    }

    /// The sheet's zones are the recipe's Card, in order, titled by tafs cloud's labels: a
    /// zone its Card leaves empty isn't drawn.
    func testAnEmptyZoneIsLeftOutOfTheSheet() throws {
        let read = try JSONDecoder().decode(TafsCloud.Recipes.self, from: Data(Self.shown.utf8))
        let refunds = read.zones(of: read.recipes[0])
        XCTAssertEqual(refunds.map(\.id), ["allows", "holds"], "it never does nothing: no third zone")
        XCTAssertEqual(refunds.map(\.title), ["Macht es selbst", "Fragt dich zuerst"])
        XCTAssertEqual(refunds.map(\.lines), [["Erstattungen bis 40 EUR"], ["Erstattungen über 40 EUR"]])
        let orders = read.zones(of: read.recipes[1])
        XCTAssertEqual(orders.map(\.id), ["holds", "never"], "it does nothing on its own: no first zone")
        XCTAssertEqual(orders.map(\.title), ["Fragt dich zuerst", "Macht es nie"])
        XCTAssertTrue(read.zones(of: TafsCloud.Recipes.Recipe(id: "x", title: "X")).isEmpty)
        XCTAssertEqual(read.handWords, "An Coach übergeben")
    }

    /// Hand it to Coach opens a new Coach conversation with the recipe's words in the box.
    /// Nothing is sent, and nothing is asked of the person: no Face ID yet.
    func testHandItToCoachFillsTheBoxAndSendsNothing() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        XCTAssertTrue(model.mayUseCoach)
        let recipe = try XCTUnwrap(model.recipes?.recipes.first)
        model.setupDraft = "something typed before"
        StubProtocol.sent = []
        model.handRecipeToCoach(recipe)
        XCTAssertEqual(model.setupDraft, "Erstatte Kunden bis 40 EUR.")
        XCTAssertTrue(model.coachOpen)
        XCTAssertTrue(model.setupFresh, "a new conversation")
        XCTAssertTrue(model.setupHanded)
        XCTAssertFalse(model.setupStarted, "Coach isn't started by handing it words")
        XCTAssertTrue(StubProtocol.sent.isEmpty, "nothing is sent")
        XCTAssertTrue(signer.prompts.isEmpty, "and no Face ID is asked for")
        XCTAssertTrue(model.setupThread.messages.isEmpty)
        // Another new conversation is no longer the handed one.
        model.newCoachConversation()
        XCTAssertFalse(model.setupHanded)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Someone who may not use Coach hands nothing over.
    func testSomeoneWhoMayNotUseCoachHandsNothingOver() async throws {
        let model = await model()
        StubProtocol.responses["GET /v1/me/access"] = (200, #"{"agents":{"setup":{"use":false,"oversee":false,"manage":false,"groups":[]}}}"#)
        await model.refreshPeople()
        XCTAssertFalse(model.mayUseCoach)
        let recipe = try XCTUnwrap(model.recipes?.recipes.first)
        model.handRecipeToCoach(recipe)
        XCTAssertFalse(model.coachOpen)
        XCTAssertEqual(model.setupDraft, "")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Words first: on a phone where Coach isn't started, Send starts it behind one Face ID,
    /// and then sends the words. One prompt, not two: the same unlock signs the phone's
    /// enrolment and the draft.
    func testSendOnAnUnstartedPhoneStartsCoachWithOneFaceIDThenSends() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        serveStart()
        let recipe = try XCTUnwrap(model.recipes?.recipes.first)
        model.handRecipeToCoach(recipe)
        XCTAssertFalse(model.setupStarted)
        StubProtocol.sent = []

        let taken = await model.submitSetup(model.setupDraft)
        XCTAssertTrue(taken, model.setupError ?? "")
        await model.setupStream?.value
        XCTAssertEqual(signer.prompts, ["tafs.setup.v1|t_01"], "one Face ID on a first Start")
        XCTAssertTrue(model.setupStarted)
        XCTAssertEqual(sent("POST", "cloud.test", "/v1/setup").count, 1)
        let message = sent("POST", "cloud.test", "/v1/tafs/taf-setup/messages/stream")
        XCTAssertEqual(message.count, 1, "sent once, after Start")
        XCTAssertEqual(body(message.first)["text"] as? String, "Erstatte Kunden bis 40 EUR.")
        // Start came first.
        let order = StubProtocol.sent.compactMap { $0.url?.path }
        let started = try XCTUnwrap(order.firstIndex(of: "/v1/setup"))
        let said = try XCTUnwrap(order.firstIndex(of: "/v1/tafs/taf-setup/messages/stream"))
        XCTAssertLessThan(started, said)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A Start that's cancelled sends nothing: the message isn't taken, so the composer keeps
    /// the words, and nothing shows as sent.
    func testACancelledStartKeepsTheWordsAndSendsNothing() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        serveStart()
        let recipe = try XCTUnwrap(model.recipes?.recipes.first)
        model.handRecipeToCoach(recipe)
        signer.refuse = true
        StubProtocol.sent = []

        let taken = await model.submitSetup(model.setupDraft)
        XCTAssertFalse(taken, "not taken: the composer puts the words back")
        XCTAssertEqual(model.setupDraft, "Erstatte Kunden bis 40 EUR.")
        XCTAssertFalse(model.setupStarted)
        XCTAssertTrue(model.setupHanded, "the box stays, with the words")
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/setup").isEmpty)
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/tafs/taf-setup/messages/stream").isEmpty)
        XCTAssertTrue(model.setupThread.messages.isEmpty, "nothing shows as sent")
        // Nothing to send starts nothing either.
        signer.refuse = false
        let empty = await model.submitSetup("   ")
        XCTAssertFalse(empty)
        XCTAssertTrue(signer.prompts.isEmpty, "an empty box asks for no Face ID")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// What a send belongs to is taken before Coach's start: another conversation opened while Coach starts (Improve on
    /// another taf does the same) gets nothing (fails when the send reads the conversation on screen after the start).
    func testASendThatStartsCoachSendsNothingIfAnotherConversationIsOpenedMeanwhile() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        serveStart()
        let recipe = try XCTUnwrap(model.recipes?.recipes.first)
        model.handRecipeToCoach(recipe)
        let words = model.setupDraft
        signer.during = { model.newSetupChat() }
        StubProtocol.sent = []

        let taken = await model.submitSetup(words)
        XCTAssertFalse(taken, "not taken: the screen gives the words back to their own box, taken at Send")
        XCTAssertTrue(model.setupStarted, "Coach is started all the same")
        let messages = StubProtocol.sent.filter { $0.url?.path.hasPrefix("/v1/tafs/taf-setup/messages") == true }
        XCTAssertTrue(messages.isEmpty, "nothing went to the conversation opened meanwhile")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A message tafs cloud took is sent, even when another conversation was opened while it was on its way: it never
    /// reads as not sent, so the words never come back to be sent twice (fails when leaving reads as a failure).
    func testAMessageTakenWhileAnotherConversationOpensIsStillSent() async throws {
        let model = await model()
        serveStart()
        let recipe = try XCTUnwrap(model.recipes?.recipes.first)
        model.handRecipeToCoach(recipe)
        let first = await model.submitSetup(model.setupDraft)
        XCTAssertTrue(first, model.setupError ?? "")
        await model.setupStream?.value

        StubProtocol.holdOnce = "POST /v1/tafs/taf-setup/messages/stream"
        let sending = Task { await model.submitSetup("and only under 50") }
        // Never waits for good: a send that took another way fails here, it doesn't hang the run.
        let arrived = await withCheckedContinuation { (done: CheckedContinuation<Bool, Never>) in
            DispatchQueue.global().async { done.resume(returning: StubProtocol.arrived.wait(timeout: .now() + 30) == .success) }
        }
        guard arrived else {
            StubProtocol.holdOnce = nil
            sending.cancel()
            return XCTFail("the second message never reached tafs cloud's stream")
        }
        model.newSetupChat()
        StubProtocol.release.signal()
        let taken = await sending.value
        XCTAssertTrue(taken, "tafs cloud took it: sent, so nothing comes back to the box")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A send that fails after the person signed out gives nothing back: their words never reach the box of whoever is
    /// signed in next (fails when the words go back whatever account is in).
    func testASendThatFailsAfterASignOutGivesNothingBack() async throws {
        let model = await model()
        serveStart()
        let recipe = try XCTUnwrap(model.recipes?.recipes.first)
        model.handRecipeToCoach(recipe)
        let first = await model.submitSetup(model.setupDraft)
        XCTAssertTrue(first, model.setupError ?? "")
        await model.setupStream?.value

        StubProtocol.holdOnce = "POST /v1/tafs/taf-setup/messages/stream"
        let sending = Task { await model.submitSetup("and only under 50") }
        // Never waits for good: a send that took another way fails here, it doesn't hang the run.
        let arrived = await withCheckedContinuation { (done: CheckedContinuation<Bool, Never>) in
            DispatchQueue.global().async { done.resume(returning: StubProtocol.arrived.wait(timeout: .now() + 30) == .success) }
        }
        guard arrived else {
            StubProtocol.holdOnce = nil
            sending.cancel()
            return XCTFail("the second message never reached tafs cloud's stream")
        }
        _ = await model.signOut()
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages/stream"] = (500, #"{"error":"down"}"#)
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages"] = (500, #"{"error":"down"}"#)
        StubProtocol.release.signal()
        let taken = await sending.value
        XCTAssertTrue(taken, "nothing to put back: another account may be in by now")
        XCTAssertEqual(model.setupDraft, "", "no words of the signed-out person in the box")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A send that fails after another conversation was opened leaves nothing in that conversation: no row, and its words
    /// go back to the box they were written in (fails when it's kept as a row of the conversation on screen).
    func testASendThatFailsAfterAnotherConversationOpensLeavesNothingThere() async throws {
        let model = await model()
        serveStart()
        let recipe = try XCTUnwrap(model.recipes?.recipes.first)
        model.handRecipeToCoach(recipe)
        let first = await model.submitSetup(model.setupDraft)
        XCTAssertTrue(first, model.setupError ?? "")
        await model.setupStream?.value

        StubProtocol.holdOnce = "POST /v1/tafs/taf-setup/messages/stream"
        let sending = Task { await model.submitSetup("and only under 50") }
        let arrived = await withCheckedContinuation { (done: CheckedContinuation<Bool, Never>) in
            DispatchQueue.global().async { done.resume(returning: StubProtocol.arrived.wait(timeout: .now() + 30) == .success) }
        }
        guard arrived else {
            StubProtocol.holdOnce = nil
            sending.cancel()
            return XCTFail("the second message never reached tafs cloud's stream")
        }
        model.newSetupChat()
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages/stream"] = (500, #"{"error":"down"}"#)
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages"] = (500, #"{"error":"down"}"#)
        StubProtocol.release.signal()
        let taken = await sending.value
        XCTAssertFalse(taken, "not taken: its words go back to their own box, taken at Send, not this one")
        XCTAssertTrue(model.setupUnsent.isEmpty, "and no row of it here")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Coach's box belongs to the conversation it was typed in: another conversation opens with its own, and going back
    /// finds the words again (fails when Coach keeps one box for every conversation).
    func testCoachsBoxIsKeptForEachConversation() async throws {
        let model = await model()
        serveStart()
        let recipe = try XCTUnwrap(model.recipes?.recipes.first)
        model.handRecipeToCoach(recipe)
        let first = await model.submitSetup(model.setupDraft)
        XCTAssertTrue(first, model.setupError ?? "")
        await model.setupStream?.value
        XCTAssertEqual(model.setupBoxKey, "chat:s1", "the first conversation is named")
        model.setupDraft = "for the first one"
        model.newSetupChat()
        XCTAssertEqual(model.setupDraft, "", "a new conversation opens with its own box")
        model.setupDraft = "for a new one"
        await model.openSetupChat("s1")
        XCTAssertEqual(model.setupDraft, "for the first one", "back to the first: its words are there")
        model.newSetupChat()
        XCTAssertEqual(model.setupDraft, "for a new one", "and the new one kept its own")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Words typed while a new conversation's first message is on its way stay in its box once tafs cloud names it: it's
    /// the same conversation (fails when the box is left under the key it had before it was named).
    func testWordsTypedWhileTheFirstMessageIsOnItsWayFollowItsConversation() async throws {
        let model = await model()
        serveStart()
        let recipe = try XCTUnwrap(model.recipes?.recipes.first)
        model.handRecipeToCoach(recipe)
        let first = await model.submitSetup(model.setupDraft)
        XCTAssertTrue(first, model.setupError ?? "")
        await model.setupStream?.value
        model.newSetupChat()
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages/stream"] = (200, """
        event: session
        data: {"session":"s2","new_session":true}

        event: end
        data: {"status":"COMPLETED","stop":"answered"}


        """)
        StubProtocol.holdOnce = "POST /v1/tafs/taf-setup/messages/stream"
        let sending = Task { await model.submitSetup("Chase my overdue invoices") }
        let arrived = await withCheckedContinuation { (done: CheckedContinuation<Bool, Never>) in
            DispatchQueue.global().async { done.resume(returning: StubProtocol.arrived.wait(timeout: .now() + 30) == .success) }
        }
        guard arrived else {
            StubProtocol.holdOnce = nil
            sending.cancel()
            return XCTFail("the message never reached tafs cloud's stream")
        }
        model.setupDraft = "and only the ones over 30 days"
        StubProtocol.release.signal()
        _ = await sending.value
        await model.setupStream?.value
        XCTAssertEqual(model.setupBoxKey, "chat:s2")
        XCTAssertEqual(model.setupDraft, "and only the ones over 30 days")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A new conversation left before its first message is answered keeps its own box: the next new one opens empty, and
    /// once tafs cloud names the first, what was typed in it after Send is in its box (fails when two nameless
    /// conversations share one).
    func testANewConversationLeftBeforeItsAnswerKeepsItsOwnBox() async throws {
        let model = await model()
        serveStart()
        let recipe = try XCTUnwrap(model.recipes?.recipes.first)
        model.handRecipeToCoach(recipe)
        let first = await model.submitSetup(model.setupDraft)
        XCTAssertTrue(first, model.setupError ?? "")
        await model.setupStream?.value
        model.newSetupChat()
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages/stream"] = (200, """
        event: session
        data: {"session":"s3","new_session":true}

        event: end
        data: {"status":"COMPLETED","stop":"answered"}


        """)
        StubProtocol.holdOnce = "POST /v1/tafs/taf-setup/messages/stream"
        let sending = Task { await model.submitSetup("Chase my overdue invoices") }
        let arrived = await withCheckedContinuation { (done: CheckedContinuation<Bool, Never>) in
            DispatchQueue.global().async { done.resume(returning: StubProtocol.arrived.wait(timeout: .now() + 30) == .success) }
        }
        guard arrived else {
            StubProtocol.holdOnce = nil
            sending.cancel()
            return XCTFail("the message never reached tafs cloud's stream")
        }
        model.setupDraft = "and only the ones over 30 days"
        model.newSetupChat()
        XCTAssertEqual(model.setupDraft, "", "the second new conversation opens empty")
        StubProtocol.release.signal()
        let taken = await sending.value
        XCTAssertTrue(taken, "tafs cloud took it")
        for _ in 0..<200 where model.setupBoxes["chat:s3"] == nil { try await Task.sleep(nanoseconds: 10_000_000) }
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation/s3"] = (200, #"{"messages":[]}"#)
        await model.openSetupChat("s3")
        XCTAssertEqual(model.setupDraft, "and only the ones over 30 days", "the first, once named, has what was typed after Send")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A steer tafs cloud took after the person signed out writes nothing into the next account's thread (fails when the
    /// steer checks only the conversation, which a sign-out doesn't move).
    func testASteerTakenAfterASignOutWritesNothing() async throws {
        let model = await model()
        serveStart()
        let recipe = try XCTUnwrap(model.recipes?.recipes.first)
        model.handRecipeToCoach(recipe)
        let first = await model.submitSetup(model.setupDraft)
        XCTAssertTrue(first, model.setupError ?? "")
        await model.setupStream?.value
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation/s1"] = (200, #"{"messages":[],"working":{"session":"s1","run":"r1"}}"#)
        await model.loadSetupThread()
        XCTAssertTrue(model.setupThinking, "Coach reads as at work")

        StubProtocol.holdOnce = "POST /v1/tafs/taf-setup/steer"
        let sending = Task { await model.submitSetup("and only under 50") }
        let arrived = await withCheckedContinuation { (done: CheckedContinuation<Bool, Never>) in
            DispatchQueue.global().async { done.resume(returning: StubProtocol.arrived.wait(timeout: .now() + 30) == .success) }
        }
        guard arrived else {
            StubProtocol.holdOnce = nil
            sending.cancel()
            return XCTFail("the message never reached the steer")
        }
        _ = await model.signOut()
        StubProtocol.responses["POST /v1/tafs/taf-setup/steer"] = (200, #"{"run":"r1","status":"RUNNING"}"#)
        StubProtocol.release.signal()
        let taken = await sending.value
        XCTAssertTrue(taken)
        XCTAssertNil(model.setupThread.steering, "nothing of the signed-out person's in the next thread")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A message written while Coach works that never reaches tafs cloud leaves no "not sent" row once the person signed out:
    /// the next person never finds it, with a Retry that would send it from their account (fails when the steer's last
    /// catch keeps the row whoever is signed in).
    func testASteerThatFailsAfterASignOutLeavesNoRow() async throws {
        let model = await model()
        serveStart()
        let recipe = try XCTUnwrap(model.recipes?.recipes.first)
        model.handRecipeToCoach(recipe)
        let first = await model.submitSetup(model.setupDraft)
        XCTAssertTrue(first, model.setupError ?? "")
        await model.setupStream?.value
        // Coach at work in its run: what's written now goes to that run.
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation/s1"] = (200, #"{"messages":[],"working":{"session":"s1","run":"r1"}}"#)
        await model.loadSetupThread()
        XCTAssertTrue(model.setupThinking, "Coach reads as at work")

        StubProtocol.holdOnce = "POST /v1/tafs/taf-setup/steer"
        let sending = Task { await model.submitSetup("and only under 50") }
        let arrived = await withCheckedContinuation { (done: CheckedContinuation<Bool, Never>) in
            DispatchQueue.global().async { done.resume(returning: StubProtocol.arrived.wait(timeout: .now() + 30) == .success) }
        }
        guard arrived else {
            StubProtocol.holdOnce = nil
            sending.cancel()
            return XCTFail("the message never reached the steer")
        }
        _ = await model.signOut()
        StubProtocol.responses["POST /v1/tafs/taf-setup/steer"] = (503, #"{"error":"unavailable"}"#)
        StubProtocol.release.signal()
        let taken = await sending.value
        XCTAssertTrue(taken, "nothing to put back")
        XCTAssertTrue(model.setupUnsent.isEmpty, "no row of the signed-out person's words")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Retry of a message that isn't taken puts its row back only in the conversation it was written in: another opened
    /// meanwhile never shows it, nor its Retry to that conversation's route (fails when Retry puts the row back wherever
    /// the person is).
    func testARetryNotTakenPutsItsRowBackOnlyInItsOwnConversation() async throws {
        let model = await model()
        serveStart()
        let recipe = try XCTUnwrap(model.recipes?.recipes.first)
        model.handRecipeToCoach(recipe)
        let first = await model.submitSetup(model.setupDraft)
        XCTAssertTrue(first, model.setupError ?? "")
        await model.setupStream?.value
        // A message that doesn't get through stays as not sent, with Retry.
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages/stream"] = (500, #"{"error":"down"}"#)
        StubProtocol.responses["POST /v1/tafs/taf-setup/messages"] = (500, #"{"error":"down"}"#)
        model.setupDraft = ""
        let kept = await model.submitSetup("and only under 50")
        XCTAssertTrue(kept, "kept in the thread as not sent")
        let row = try XCTUnwrap(model.setupUnsent.first)

        StubProtocol.holdOnce = "POST /v1/tafs/taf-setup/messages/stream"
        let retrying = Task { await model.retrySetup(row) }
        let arrived = await withCheckedContinuation { (done: CheckedContinuation<Bool, Never>) in
            DispatchQueue.global().async { done.resume(returning: StubProtocol.arrived.wait(timeout: .now() + 30) == .success) }
        }
        guard arrived else {
            StubProtocol.holdOnce = nil
            retrying.cancel()
            return XCTFail("the retry never reached tafs cloud")
        }
        model.newSetupChat()
        StubProtocol.release.signal()
        await retrying.value
        XCTAssertTrue(model.setupUnsent.isEmpty, "the new conversation shows no row of the one left")
        XCTAssertEqual(model.setupDraft, "", "nor its words")
        // Back in the conversation it was written in: its words are in its box.
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation/s1"] = (200, #"{"messages":[]}"#)
        await model.openSetupChat("s1")
        XCTAssertEqual(model.setupDraft, "and only under 50", "a Retry overtaken by another conversation keeps its words")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Words given back to a box whose conversation was named meanwhile land where it went, on screen (fails when they go
    /// to the box's old name, which nothing shows again).
    func testWordsGivenBackFollowTheirBoxOnceItsConversationIsNamed() async throws {
        let model = await model()
        serveStart()
        let recipe = try XCTUnwrap(model.recipes?.recipes.first)
        model.handRecipeToCoach(recipe)
        let box = model.takeSetupBox()
        // As Send does: the box empties as the message goes.
        let words = model.setupDraft
        model.setupDraft = ""
        let first = await model.submitSetup(words)
        XCTAssertTrue(first, model.setupError ?? "")
        await model.setupStream?.value
        XCTAssertEqual(model.setupBoxKey, "chat:s1", "named by tafs cloud")
        model.giveBackSetup("and only under 50", to: box)
        XCTAssertEqual(model.setupDraft, "and only under 50")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Words given back to a box that has newer words in it come first, and nothing is dropped (fails when the box keeps
    /// only what's there).
    func testWordsGivenBackToABoxWithWordsInItComeFirst() async throws {
        let model = await model()
        serveStart()
        let recipe = try XCTUnwrap(model.recipes?.recipes.first)
        model.handRecipeToCoach(recipe)
        let first = await model.submitSetup(model.setupDraft)
        XCTAssertTrue(first, model.setupError ?? "")
        await model.setupStream?.value
        model.setupDraft = "the next one"
        model.giveBackSetup("the one that didn't go", to: model.setupBoxKey)
        XCTAssertEqual(model.setupDraft, "the one that didn't go\nthe next one")
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A phone that can't approve yet starts nothing with handed words: Send takes nothing,
    /// asks for no Face ID and sends nothing, and the words stay for when it can. Once it can,
    /// the same Send starts Coach behind its one prompt.
    func testAPhoneThatCantApproveYetKeepsTheHandedWordsAndStartsNothing() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        serveStart()
        let recipe = try XCTUnwrap(model.recipes?.recipes.first)
        var device = ApprovalReadiness.unavailable(lockedOut: true)
        model.readApprovalReadiness = { device }
        model.checkApprovalReadiness()
        XCTAssertTrue(model.approvalBlocked)

        model.handRecipeToCoach(recipe)
        XCTAssertEqual(model.setupDraft, "Erstatte Kunden bis 40 EUR.", "the words are kept")
        StubProtocol.sent = []
        let taken = await model.submitSetup(model.setupDraft)
        XCTAssertFalse(taken, "not taken: the words stay")
        XCTAssertTrue(signer.prompts.isEmpty, "a phone that can't approve is asked nothing")
        XCTAssertFalse(model.setupStarted)
        XCTAssertEqual(model.setupDraft, "Erstatte Kunden bis 40 EUR.")
        XCTAssertTrue(model.setupHanded)
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/setup").isEmpty)
        XCTAssertTrue(model.setupThread.messages.isEmpty, "nothing shows as sent")

        // The phone can approve again: the words are still there, and Send starts Coach.
        device = .ready
        model.checkApprovalReadiness()
        XCTAssertFalse(model.approvalBlocked)
        let started = await model.submitSetup(model.setupDraft)
        XCTAssertTrue(started, model.setupError ?? "")
        await model.setupStream?.value
        XCTAssertEqual(signer.prompts, ["tafs.setup.v1|t_01"])
        Keychain.delete(AppModel.planqueAccount)
    }
}
