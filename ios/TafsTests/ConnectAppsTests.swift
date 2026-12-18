import CryptoKit
import XCTest
@testable import Tafs

/// Starting a connection from Connect apps, and giving an API-key vendor its key.
@MainActor
final class ConnectAppsTests: XCTestCase {
    func testStartAnswersAGrantToApprove() throws {
        let oauth = try JSONDecoder().decode(TafsCloud.ConnectStart.self, from: Data(#"{"grant":"g_1"}"#.utf8))
        XCTAssertEqual(oauth, TafsCloud.ConnectStart(grant: "g_1", needsKey: false))
        let key = try JSONDecoder().decode(TafsCloud.ConnectStart.self, from: Data(#"{"grant":"g_2","needs_key":true}"#.utf8))
        XCTAssertTrue(key.needsKey)
        // tafs cloud passes planque's grant on whole: its id is what's approved.
        let whole = try JSONDecoder().decode(TafsCloud.ConnectStart.self, from: Data(#"{"grant":{"id":"g_3","request":{"profile":{}}},"needs_key":true}"#.utf8))
        XCTAssertEqual(whole, TafsCloud.ConnectStart(grant: "g_3", needsKey: true))
    }

    /// One row per app across pages (tafs#2821): a later page that brings an app again replaces its row in place; an app new
    /// to the list is added after. A tafs cloud before it keys rows by entry, as before.
    func testAPageThatBringsAnAppAgainKeepsOneRowInItsPlace() throws {
        func app(_ entry: String, _ key: String?, state: String = "available") throws -> TafsCloud.ConnectApps.App {
            let field = key.map { #","app":"\#($0)""# } ?? ""
            return try JSONDecoder().decode(TafsCloud.ConnectApps.App.self, from: Data(#"{"entry":"\#(entry)"\#(field),"title":"\#(entry)","state":"\#(state)"}"#.utf8))
        }
        let shown = [try app("notion@1", "notion"), try app("connector:composio:gmail", "gmail"), try app("qonto@1", nil)]
        let page = [try app("connector:composio:notion", "notion", state: "connected"), try app("connector:composio:slack", "slack"), try app("qonto@1", nil)]
        let rows = TafsCloud.ConnectApps.merged(shown, page)
        XCTAssertEqual(rows.map(\.entry), ["connector:composio:notion", "connector:composio:gmail", "qonto@1", "connector:composio:slack"])
        XCTAssertEqual(rows.first?.state, "connected", "the later page's read of the app")
        XCTAssertEqual(Set(rows.map(\.rowKey)).count, rows.count, "one row per app")
    }

    /// tafs#2821's review: planque lists its direct Stripe entry on the first page only, and a later page may bring Stripe
    /// again by its managed route alone. A direct connection the account holds keeps its row, and the row keeps both routes,
    /// so the managed connection is reachable too; the earlier row is replaced only by one that's the person's own as well.
    func testADirectConnectionOnPageOneKeepsItsRowWhenALaterPageBringsTheAppAgain() throws {
        func app(_ json: String) throws -> TafsCloud.ConnectApps.App { try JSONDecoder().decode(TafsCloud.ConnectApps.App.self, from: Data(json.utf8)) }
        let direct = try app(#"{"entry":"stripe","app":"stripe","title":"Stripe","state":"connected","grant":"g_direct","routes":[{"entry":"stripe","kind":"own","state":"connected","grant":"g_direct"}]}"#)
        let managedLater = try app(#"{"entry":"connector:composio:stripe","app":"stripe","title":"Stripe","state":"connected","grant":"g_managed","routes":[{"entry":"connector:composio:stripe","kind":"managed","state":"connected","grant":"g_managed"}]}"#)
        let rows = TafsCloud.ConnectApps.merged([direct], [managedLater])
        XCTAssertEqual(rows.count, 1)
        XCTAssertEqual(rows[0].routes.map(\.entry), ["connector:composio:stripe", "stripe"], "both routes, the later read's first")
        XCTAssertEqual(rows[0].grants, ["g_managed", "g_direct"], "both connections reachable")
        // The later page brings it only as a managed sign-in not made: the direct connection keeps its row.
        let offered = try app(#"{"entry":"connector:composio:stripe","app":"stripe","title":"Stripe","state":"available","routes":[{"entry":"connector:composio:stripe","kind":"managed","state":"available"}]}"#)
        let kept = TafsCloud.ConnectApps.merged([direct], [offered])
        XCTAssertEqual(kept.map(\.entry), ["stripe"])
        XCTAssertEqual(kept[0].state, "connected")
        XCTAssertEqual(kept[0].routes.map(\.entry), ["stripe", "connector:composio:stripe"])
    }

    /// Connect apps comes a page at a time: the next with the provider and cursor the last gave,
    /// a cursor's + kept as a value.
    func testTheNextPageAsksWithItsCursor() async throws {
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let cloud = TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: URLSession(configuration: config))
        StubProtocol.responses["GET /v1/connect/apps?q=mail"] = (200, #"{"apps":[{"entry":"connector:composio:gmail","vendor":"Gmail","title":"Gmail","how":"oauth"}],"by_key":true,"provider":"composio","next_cursor":"a+b/c"}"#)
        let first = try await cloud.connectApps("mail")
        XCTAssertEqual(first.provider, "composio")
        XCTAssertEqual(first.nextCursor, "a+b/c")
        _ = try? await cloud.connectApps("mail", provider: first.provider, cursor: first.nextCursor) // what it asks is what's checked
        let url = try XCTUnwrap(StubProtocol.sent.last?.url)
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        XCTAssertEqual(items.first { $0.name == "cursor" }?.value, "a+b/c")
        XCTAssertEqual(items.first { $0.name == "provider" }?.value, "composio")
        XCTAssertEqual(items.first { $0.name == "q" }?.value, "mail")
        XCTAssertTrue(url.absoluteString.contains("a%2Bb"), url.absoluteString)
    }

    /// The read carries this phone's signed grants read when it has one, as Setup's does, so
    /// tafs cloud can list each removed taf's connections; without one, no header is sent.
    func testTheReadSendsTheSignedGrantsRead() async throws {
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let cloud = TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: URLSession(configuration: config))
        StubProtocol.responses["GET /v1/connect/apps"] = (200, #"{"apps":[],"removed_tafs":[{"agent":"gone-1","grants":[{"grant":"g2","used_by":[]}]}]}"#)
        let page = try await cloud.connectApps(proof: "t=1,v1=sig,d=dev_phone01")
        XCTAssertEqual(StubProtocol.sent.last?.value(forHTTPHeaderField: "Planque-Device-Signature"), "t=1,v1=sig,d=dev_phone01")
        XCTAssertEqual(page.removedTafs.first?.grants?.first?.grant, "g2")
        _ = try await cloud.connectApps()
        XCTAssertNil(StubProtocol.sent.last?.value(forHTTPHeaderField: "Planque-Device-Signature"))
    }

    /// A Slack door listens through the taf's Slack bot connection, known by planque's mark,
    /// and the phone signs only the account, the event and the channel: planque builds the rest.
    func testASlackDoorSubscribesOnlyTheApprovedChannel() async throws {
        let grantJSON = #"{"id":"g_9","status":"connected","text":"t","digest":"d","account":"T0123","events":[],"request":{"server":"https://composio.test","agent":"desk","tools":[],"connector":{"provider":"composio","toolkit":"slackbot"}}}"#
        let grant = try KIFFClient.decoder.decode(PlanqueClient.Grant.self, from: Data(grantJSON.utf8))
        XCTAssertTrue(grant.slackBot)
        var marked = grant
        marked.entry = "connector:composio:notion"
        XCTAssertFalse(marked.slackBot, "planque's entry decides, when it's there")

        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let planque = PlanqueClient(baseURL: URL(string: "https://planque.test")!, session: URLSession(configuration: config))
        planque.tenant = "t_01"
        planque.signer = { _ in "sig" }
        planque.deviceID = "dev_phone01"
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_9/triggers"] = (201, #"{"trigger":"ti_1","account":"T0123","channels":["C0REFUNDS"]}"#)
        let trigger = try await planque.subscribe(grantID: grant.id, account: "T0123", slug: PlanqueClient.slackMessageTrigger, channels: ["C0REFUNDS"])
        XCTAssertEqual(trigger, "ti_1")
        let sent = try XCTUnwrap(StubProtocol.sent.last { $0.url?.path == "/v1/accounts/t_01/grants/g_9/triggers" })
        let body = try XCTUnwrap(try JSONSerialization.jsonObject(with: try XCTUnwrap(sent.httpBody)) as? [String: Any])
        XCTAssertEqual(Set(body.keys), ["account", "slug", "channels"], "no config: planque builds it from the channels")
        XCTAssertEqual(body["channels"] as? [String], ["C0REFUNDS"])
        XCTAssertNotNil(sent.value(forHTTPHeaderField: "Planque-Device-Signature"))
    }

    /// A connection starts for one taf: its tafs cloud id goes in the body.
    func testStartNamesItsTaf() async throws {
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let cloud = TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: URLSession(configuration: config))
        StubProtocol.responses["POST /v1/connect/apps/holded@1"] = (200, #"{"grant":{"id":"g_4"}}"#)
        let start = try await cloud.startConnect("holded@1", taf: "taf_01")
        XCTAssertEqual(start.grant, "g_4")
        let sent = try XCTUnwrap(StubProtocol.sent.last)
        let json = try XCTUnwrap(try JSONSerialization.jsonObject(with: try XCTUnwrap(sent.httpBody)) as? [String: Any])
        XCTAssertEqual(json["taf"] as? String, "taf_01")
    }

    /// Connect apps' direct Connect (the owner's rule: an app connects with no taf): the start names no taf, `{}` or
    /// `{login}`, as `contracts/connect-apps-start-direct.json` pins, and reads the same `{grant}` answer. A row reads
    /// `direct` only when it's true; absent is not offered.
    func testADirectStartNamesNoTafAndOnlyADirectRowOffersIt() async throws {
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let cloud = TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: URLSession(configuration: config))
        StubProtocol.responses["POST /v1/connect/apps/stripe@1"] = (200, #"{"grant":{"id":"g-new"}}"#)
        let start = try await cloud.startConnect("stripe@1", taf: nil)
        XCTAssertEqual(start.grant, "g-new")
        let json = try XCTUnwrap(try JSONSerialization.jsonObject(with: try XCTUnwrap(StubProtocol.sent.last?.httpBody)) as? [String: Any])
        XCTAssertTrue(json.isEmpty, "no taf, no login: {}")
        _ = try await cloud.startConnect("stripe@1", taf: nil, login: "ana@shop.example")
        let withLogin = try XCTUnwrap(try JSONSerialization.jsonObject(with: try XCTUnwrap(StubProtocol.sent.last?.httpBody)) as? [String: Any])
        XCTAssertEqual(withLogin as? [String: String], ["login": "ana@shop.example"])

        func app(_ extra: String) throws -> TafsCloud.ConnectApps.App {
            try JSONDecoder().decode(TafsCloud.ConnectApps.App.self, from: Data(#"{"entry":"stripe@1","vendor":"Stripe","title":"Stripe""#.utf8 + Data(extra.utf8) + Data("}".utf8)))
        }
        XCTAssertEqual(try app(#","direct":true"#).direct, true)
        XCTAssertEqual(try app(#","direct":false"#).direct, false)
        XCTAssertNil(try app("").direct, "absent: not offered")
    }

    /// The start carries this phone's signed grants read, so tafs cloud decides the taf needs the app by its Card.
    func testStartSendsItsOwnSignedRead() async throws {
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let cloud = TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: URLSession(configuration: config))
        StubProtocol.responses["POST /v1/connect/apps/holded@1"] = (200, #"{"grant":"g_4"}"#)
        _ = try await cloud.startConnect("holded@1", taf: "taf_01", proof: "t=1,v1=read")
        XCTAssertEqual(StubProtocol.sent.last?.value(forHTTPHeaderField: "Planque-Device-Signature"), "t=1,v1=read")
    }

    /// When tafs cloud couldn't read the removed tafs, its line comes with the empty list and reads as sent; a blank or
    /// missing one is nil, and one the app can't read never fails the page.
    func testTheRemovedTafsNoteReadsAsSent() throws {
        let decode = { (json: String) in try JSONDecoder().decode(TafsCloud.ConnectApps.self, from: Data(json.utf8)) }
        let unread = try decode(#"{"apps":[],"removed_tafs":[],"removed_tafs_unread":true,"removed_tafs_note":"Removed tafs couldn't be read just now, so none are offered to clear. Try again later."}"#)
        XCTAssertEqual(unread.removedTafsNote, "Removed tafs couldn't be read just now, so none are offered to clear. Try again later.")
        XCTAssertTrue(unread.removedTafs.isEmpty)
        XCTAssertNil(try decode(#"{"apps":[],"removed_tafs":[]}"#).removedTafsNote)
        XCTAssertNil(try decode(#"{"apps":[],"removed_tafs_note":"  "}"#).removedTafsNote)
        XCTAssertNil(try decode(#"{"apps":[],"removed_tafs_note":7}"#).removedTafsNote, "a note it can't read is none, never the page")
    }

    /// An app whose key goes with the owner's login (Zendesk's): `login` reads as sent, and only a `true` one counts.
    func testLoginReadsAsSent() throws {
        let json = #"{"apps":[{"entry":"zendesk@1","how":"key","login":true},{"entry":"holded@1","how":"key","login":"yes"},{"entry":"gmail"}],"by_key":true}"#
        let apps = try JSONDecoder().decode(TafsCloud.ConnectApps.self, from: Data(json.utf8)).apps
        XCTAssertEqual(apps.map(\.login), [true, false, false])
    }

    /// The owner's login goes with the start as `login`; without one, nothing is added.
    func testStartSendsTheLoginWhenGiven() async throws {
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let cloud = TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: URLSession(configuration: config))
        StubProtocol.responses["POST /v1/connect/apps/zendesk@1"] = (200, #"{"grant":"g_5","needs_key":true}"#)
        _ = try await cloud.startConnect("zendesk@1", taf: "taf_01", login: "ana@shop.example")
        var json = try XCTUnwrap(try JSONSerialization.jsonObject(with: try XCTUnwrap(StubProtocol.sent.last?.httpBody)) as? [String: Any])
        XCTAssertEqual(json["login"] as? String, "ana@shop.example")
        _ = try await cloud.startConnect("zendesk@1", taf: "taf_01")
        json = try XCTUnwrap(try JSONSerialization.jsonObject(with: try XCTUnwrap(StubProtocol.sent.last?.httpBody)) as? [String: Any])
        XCTAssertNil(json["login"])
    }

    /// The login is checked as planque checks it: one email address, nothing that could end a Basic username.
    func testALoginIsOneEmailAddress() {
        for good in ["ana@shop.example", "ana.b+desk@shop.example.co", "a_b%c-d@x-y.example"] { XCTAssertTrue(ConnectLogin.valid(good), good) }
        for bad in ["", "ana", "ana@shop", "ana b@shop.example", "ana@shop.example/token", "ana:x@shop.example",
                    "a@b.example,c@d.example", "ané@shop.example", String(repeating: "a", count: 65) + "@shop.example"] {
            XCTAssertFalse(ConnectLogin.valid(bad), bad)
        }
    }

    /// `needed_by` and `misplaced` read as tafs cloud sends them; none sent is every taf, never an empty list.
    func testNeededByAndMisplacedReadAsSent() throws {
        let json = #"{"apps":[{"entry":"stripe@3","needed_by":[{"taf":"taf-a","name":"Refunds"}],"misplaced":[{"grant":"g9","taf":"taf-b","name":"Unanswered emails"}]},{"entry":"qonto@2","needed_by":[]},{"entry":"gmail"}],"by_key":false}"#
        let apps = try JSONDecoder().decode(TafsCloud.ConnectApps.self, from: Data(json.utf8)).apps
        XCTAssertEqual(apps[0].neededBy, [TafsCloud.ConnectApps.UsedBy(taf: "taf-a", name: "Refunds")])
        XCTAssertEqual(apps[0].misplaced, [TafsCloud.ConnectApps.Misplaced(grant: "g9", taf: "taf-b", name: "Unanswered emails")])
        XCTAssertEqual(apps[1].neededBy, [], "none needs it: Ask Coach")
        XCTAssertNil(apps[2].neededBy, "a tafs cloud that doesn't say: every taf you manage")
        XCTAssertEqual(apps[2].misplaced, [])
    }

    /// An app's connections read under their tafs, each route with who keeps it, as tafs cloud words it; none sent is nil.
    func testConnectionsAndHoldersReadAsSent() throws {
        let json = #"{"apps":[{"entry":"connector:composio:gmail","routes":[{"entry":"connector:composio:gmail","kind":"managed","how":"oauth","holder":"Composio","holder_words":"Composio holds it"},{"entry":"gmail@1","kind":"own","how":"oauth","holder":"tafs","holder_words":"tafs keeps it encrypted"}],"connections":[{"grant":"g1","taf":{"id":"taf-a","name":"Inbox"},"account":"ana@acme.example","route":{"entry":"connector:composio:gmail","how":"oauth","holder":"Composio","holder_words":"Composio holds it"},"health":{"status":"connected","words":"Connected"},"since":"2026-11-20"},{"grant":"g2","taf":{"name":"No id"},"route":{"entry":"gmail@1"}},{"grant":"g3","taf":{"id":"taf-b","name":"Follow-ups"},"route":{"entry":"gmail@1","how":"oauth"},"health":{"status":"needs_reconnect"},"since":"20 Nov"}]},{"entry":"qonto@2"}],"by_key":false}"#
        let apps = try JSONDecoder().decode(TafsCloud.ConnectApps.self, from: Data(json.utf8)).apps
        XCTAssertEqual(apps[0].routes.map(\.holderWords), ["Composio holds it", "tafs keeps it encrypted"])
        XCTAssertEqual(apps[0].routes.map(\.how), ["oauth", "oauth"])
        let conns = try XCTUnwrap(apps[0].connections)
        XCTAssertEqual(conns.map(\.grant), ["g1", "g3"], "one with no taf id is left out, never the list")
        XCTAssertEqual(conns[0].tafName, "Inbox")
        XCTAssertEqual(conns[0].account, "ana@acme.example")
        XCTAssertEqual(conns[0].route.holderWords, "Composio holds it")
        XCTAssertEqual(conns[0].statusWords, "Connected")
        XCTAssertEqual(conns[0].since, "2026-11-20")
        XCTAssertNil(conns[1].since, "a day that isn't YYYY-MM-DD isn't drawn")
        XCTAssertNil(apps[1].connections, "not sent: unknown, never none")
    }

    /// The tafs an app is offered for are those tafs cloud says need it, matched by tafs cloud's id, in its order.
    func testAnAppIsOfferedOnlyForTheTafsThatNeedIt() {
        let refunds = Taf(name: "Refunds", job: "Refunds", tools: [], colorIndex: 0, card: Card(rules: [], issuedBy: "You"))
        let emails = Taf(name: "Unanswered emails", job: "Emails", tools: [], colorIndex: 1, card: Card(rules: [], issuedBy: "You"))
        let ids = [refunds.id: "taf-a", emails.id: "taf-b"]
        let needed = [TafsCloud.ConnectApps.UsedBy(taf: "taf-a", name: "Refunds")]
        XCTAssertEqual(AppModel.connectableTafs([emails, refunds], needed: needed, cloudID: { ids[$0] }).map(\.name), ["Refunds"])
        XCTAssertEqual(AppModel.connectableTafs([emails, refunds], needed: [], cloudID: { ids[$0] }), [])
        XCTAssertEqual(AppModel.connectableTafs([emails, refunds], needed: nil, cloudID: { ids[$0] }).count, 2)
    }

    /// The key goes in its header. What the device signs is the grant's digest and the key's
    /// SHA-256, never the key, and nothing is sent for a grant whose digest doesn't match.
    func testAKeyIsGivenByItsHashInWhatsSigned() async throws {
        let request = #"{"agent":"desk","grant":"g_2","server":"https://desk.example","tenant":"t_01","tools":[],"v":"planque.grant.v1"}"#
        let digest = SHA256.hash(data: try JCS.canonical(Data(request.utf8))).map { String(format: "%02x", $0) }.joined()
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let planque = PlanqueClient(baseURL: URL(string: "https://planque.test")!, session: URLSession(configuration: config))
        planque.tenant = "t_01"
        var signed: [String] = []
        planque.signer = { signed.append(String(decoding: $0, as: UTF8.self)); return "sig" }
        planque.deviceID = "dev_phone01"
        let grantJSON = #"{"id":"g_2","status":"pending","text":"t","digest":"\#(digest)","request":\#(request),"events":[]}"#
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(grantJSON)]}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_2/key"] = (200, grantJSON.replacingOccurrences(of: "pending", with: "connected"))

        let grants = try await planque.grants()
        let grant = try XCTUnwrap(grants.first)
        let key = "desk_live_secret_123"
        let after = try await planque.giveKey(grant, key: " \(key)\n")
        XCTAssertEqual(after.status, "connected")

        let sent = try XCTUnwrap(StubProtocol.sent.last { $0.url?.path == "/v1/accounts/t_01/grants/g_2/key" })
        XCTAssertEqual(sent.value(forHTTPHeaderField: PlanqueClient.keyHeader), key, "trimmed, in its header")
        let body = String(decoding: try XCTUnwrap(sent.httpBody), as: UTF8.self)
        XCTAssertFalse(body.contains(key), "the key is never in the body")
        XCTAssertFalse(signed.joined().contains(key), "nor in what's signed")
        let json = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(body.utf8)) as? [String: Any])
        XCTAssertEqual(json["digest"] as? String, digest)
        XCTAssertEqual(json["key_sha256"] as? String, SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined())

        var other = grant
        other.digestMatches = false
        StubProtocol.sent = []
        do { _ = try await planque.giveKey(other, key: key); XCTFail("a key given for a request that doesn't match") } catch {
            XCTAssertEqual(error as? PlanqueClient.PlanqueError, .digestMismatch)
        }
        XCTAssertTrue(StubProtocol.sent.isEmpty)
    }

    private func signedInModel() async -> AppModel {
        StubProtocol.responses = [:]; StubProtocol.thenRespond = [:]; StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let model = AppModel(signer: StubSigner(),
            kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
            cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session))
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        return model
    }

    private static let appsPage = #"{"apps":[{"entry":"connector:composio:gmail","vendor":"Gmail","title":"Gmail","how":"oauth","connected":true}],"by_key":true}"#

    private func untilHeldRequestArrives() async {
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
            DispatchQueue.global().async { StubProtocol.arrived.wait(); done.resume() }
        }
    }

    func testAccountResetClearsAppsAndTheOpenApproval() async {
        let model = await signedInModel()
        StubProtocol.responses["GET /v1/connect/apps"] = (200, Self.appsPage)
        await model.loadConnectApps()
        XCTAssertNotNil(model.connectApps)
        model.connectStart = TafsCloud.ConnectStart(grant: "g_1", needsKey: false)
        model.forgetSession()
        XCTAssertNil(model.connectApps)
        XCTAssertNil(model.connectStart)
    }

    func testAnAppsResponseAfterAccountResetIsDropped() async {
        let model = await signedInModel()
        StubProtocol.responses["GET /v1/connect/apps"] = (200, Self.appsPage)
        StubProtocol.holdOnce = "GET /v1/connect/apps"
        let load = Task { await model.loadConnectApps() }
        await untilHeldRequestArrives()
        model.forgetSession()
        StubProtocol.release.signal()
        await load.value
        XCTAssertNil(model.connectApps)
    }

    func testACancelledSearchDoesNotReplaceThePage() async {
        let model = await signedInModel()
        StubProtocol.responses["GET /v1/connect/apps?q=mail"] = (200, Self.appsPage)
        StubProtocol.holdOnce = "GET /v1/connect/apps?q=mail"
        let load = Task { await model.loadConnectApps("mail") }
        await untilHeldRequestArrives()
        load.cancel()
        StubProtocol.release.signal()
        await load.value
        XCTAssertNil(model.connectApps)
        model.forgetSession()
    }

    func testATriggerBackedDoorCannotBeRemovedWithoutASigningSession() async {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let cloud = TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: URLSession(configuration: config))
        let model = AppModel(signer: StubSigner(), cloud: cloud)
        model.forgetSession()
        var door = DoorsModel.sample.doors[0]
        door.grant = "g_1"; door.trigger = "ti_1"
        let doors = DoorsModel(cloud: cloud, tafID: "taf_01")
        StubProtocol.sent = []
        await model.removeSlackDoor(door, doors: doors)
        XCTAssertFalse(StubProtocol.sent.contains { $0.httpMethod == "DELETE" })
        XCTAssertTrue(model.lastError?.contains("subscription must be stopped") == true)
    }


    /// Disconnect names the one taf it ends, says other tafs' connections stay, and the Face ID
    /// prompt asks the same; once its taf was removed, it says so (the owner's rule).
    func testDisconnectNamesTheOneTafItEnds() {
        XCTAssertEqual(DisconnectWords.title("Stripe", taf: "Invoice reminders"), "Remove access to Stripe for Invoice reminders?")
        XCTAssertEqual(DisconnectWords.title("Stripe", taf: nil), "Remove access to Stripe?")
        let message = DisconnectWords.message("Stripe", taf: "Invoice reminders")
        XCTAssertTrue(message.hasPrefix("Invoice reminders' Stripe tools stop working."), message)
        XCTAssertTrue(message.contains("Other tafs that use Stripe keep their access."), message)
        XCTAssertTrue(DisconnectWords.message("Stripe", taf: nil).hasPrefix("No taf uses Stripe now."))
        // Another taf whose Card draws on these tools stops too, and is named (tafs#546).
        XCTAssertEqual(DisconnectWords.title("Stripe", taf: "Refunds", alsoStops: ["Chargebacks"]), "Remove access to Stripe for Refunds? Chargebacks stops too.")
        // A key is deleted from tafs once no taf uses it (a key another taf's connection shares stays for that taf):
        // nothing is revoked at the vendor, and coming back takes a key, not a sign-in.
        let key = DisconnectWords.message("Qonto", taf: "Invoices", key: true)
        XCTAssertTrue(key.hasPrefix("Invoices' Qonto tools stop working."), key)
        XCTAssertTrue(key.contains("The key is deleted from tafs once no taf uses it."), key)
        XCTAssertFalse(key.contains("The key is deleted from tafs."), key)
        XCTAssertFalse(key.contains("revoked at"), key)
        XCTAssertFalse(key.contains("sign in again"), key)
        XCTAssertTrue(message.contains("revoked at Stripe"), "a sign-in still says where it's revoked: \(message)")
        XCTAssertFalse(message.contains("deleted from tafs"), message)
        let shared = DisconnectWords.message("Stripe", taf: "Refunds", alsoStops: ["Chargebacks"])
        XCTAssertTrue(shared.contains("Chargebacks' Card also uses these tools, so it stops too."), shared)
        XCTAssertEqual([Words.possessive("Coach"), Words.possessive("Refunds")], ["Coach's", "Refunds'"], "by the lines' language's rule")
        XCTAssertEqual(DisconnectWords.footer, "Removing access takes its tools from that taf only, and from any taf whose Card uses them. Other tafs keep theirs.")
    }

    /// The Connect screen's ways: tafs cloud's first route leads (it ranks a sign-in before a key), the rest follow in its
    /// order, each said as how it connects and who keeps it, in tafs cloud's words, and started with its own login. A route
    /// not set up isn't offered. The same as Android's `connectRoutes` and `routeLine`.
    func testTheConnectScreenLeadsWithTafsCloudsFirstRouteAndSaysWhoKeepsEachWay() throws {
        func app(_ json: String) throws -> TafsCloud.ConnectApps.App { try JSONDecoder().decode(TafsCloud.ConnectApps.App.self, from: Data(json.utf8)) }
        let github = try app(#"{"entry":"connector:composio:github","app":"github","name":"GitHub","title":"GitHub","state":"available","routes":["#
            + #"{"entry":"connector:composio:github","kind":"managed","how":"oauth","holder":"Composio","holder_words":"Composio holds it"},"#
            + #"{"entry":"github@2","kind":"own","how":"oauth","holder":"tafs","holder_words":"tafs keeps it encrypted","subtitle":"Issues: reads"},"#
            + #"{"entry":"github-key@1","kind":"own","how":"key","holder":"tafs","holder_words":"tafs keeps it encrypted","login":true},"#
            + #"{"entry":"github-app@1","kind":"own","how":"oauth","state":"needs_setup"}]}"#)
        let ways = ConnectWays.of(github)
        let lead = try XCTUnwrap(ways.lead)
        XCTAssertEqual(lead.entry, "connector:composio:github", "tafs cloud's first route leads")
        XCTAssertEqual(ConnectWays.leadHeading(lead), "Sign in")
        XCTAssertEqual(ConnectWays.leadButton(lead, app: "GitHub"), "Sign in to GitHub")
        XCTAssertEqual(ways.others.map(\.entry), ["github@2", "github-key@1"], "the rest in tafs cloud's order, none not set up")
        XCTAssertEqual(ConnectWays.line(lead), "Sign-in · Composio holds it")
        XCTAssertEqual(ways.others.map(ConnectWays.line), ["Sign-in · tafs keeps it encrypted", "Key · tafs keeps it encrypted"])
        XCTAssertEqual(ways.others.map { ConnectWays.title($0, app: "GitHub") }, ["GitHub's server", "GitHub key"])
        XCTAssertEqual(ways.others.map(ConnectWays.button), ["Connect", "Use a key"])
        XCTAssertEqual(ways.others.map(\.subtitle), ["Issues: reads", nil])
        XCTAssertEqual(ways.others.map(\.login), [false, true], "each route's own login, not the app's")

        // A key only: the key leads, as Key and Use a key. Nobody named keeps it: the line says how, and nothing more.
        let qonto = try app(#"{"entry":"qonto@1","app":"qonto","name":"Qonto","title":"Qonto","how":"key","routes":[{"entry":"qonto@1","kind":"own","how":"key"}]}"#)
        let key = try XCTUnwrap(ConnectWays.of(qonto).lead)
        XCTAssertEqual([ConnectWays.leadHeading(key), ConnectWays.leadButton(key, app: "Qonto"), ConnectWays.line(key)], ["Key", "Use a key", "Key"])
        XCTAssertTrue(ConnectWays.of(qonto).others.isEmpty)

        // From a tafs cloud before `routes`: the row's own entry is its one way, by its own how and login.
        let older = try app(#"{"entry":"zendesk@1","title":"Zendesk","how":"key","login":true}"#)
        XCTAssertEqual(ConnectWays.of(older), ConnectWays(lead: .init(entry: "zendesk@1", key: true, own: true, holderWords: nil, login: true), others: []))
        // An app not set up for anyone to connect yet offers no way at all.
        XCTAssertEqual(ConnectWays.of(try app(#"{"entry":"x@1","title":"X","state":"needs_setup"}"#)), ConnectWays(lead: nil, others: []))
    }

    /// Every Connect goes through the Connect screen, where the taf is picked: no taf is picked for the owner (even the only
    /// one), and the screen offers no "A new taf" and no approval on another device, which the code doesn't back yet.
    func testEveryConnectOpensTheConnectScreenWithNothingPicked() throws {
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let list = try String(contentsOf: views.appendingPathComponent("ConnectAppsView.swift"), encoding: .utf8)
        XCTAssertTrue(list.contains("case .taf, .ask: connecting = app"))
        XCTAssertTrue(list.contains("route(app) == .noTaf || route(app) == .askCoach"), "Ask Coach is its button's alone")
        XCTAssertTrue(list.contains("ConnectScreen(app: app, openedFor: taf)"))
        XCTAssertTrue(list.contains("ConnectScreen(app: app).environmentObject(model)"), "Connect <app> for another taf")
        XCTAssertFalse(list.contains("confirmationDialog(Words.Connect.whichTaf"), "the taf is picked on the Connect screen")
        let screen = try String(contentsOf: views.appendingPathComponent("ConnectScreen.swift"), encoding: .utf8)
        XCTAssertTrue(screen.contains("_picked = State(initialValue: taf)"), "only a taf opened from is picked")
        XCTAssertTrue(screen.contains(".disabled(picked == nil || starting != nil)"))
        for early in ["V2.newTaf", "approveOnPhone", "V2.full", "everyTool", "paySites", "sitesPending"] {
            XCTAssertFalse(screen.contains(early), early)
        }
    }
}
