import XCTest
@testable import Tafs

/// A taf's doors in the app (docs/doors.md): what tafs cloud sends reads as the app shows it,
/// the dial lands on the door the owner turned to, and the owner's answers reach tafs cloud.
@MainActor
final class DoorsTests: XCTestCase {
    private static let doorsJSON = #"""
    {"doors":[{"id":"email","app":"email","kind":"email","label":"Email","open":true,"address":"refunds@tafs.example",
      "proof":"proven","how":"The email must pass the sender check","keys":[{"id":"ana@acme.example","auto":true}],
      "today":2,"limit":20,"resting":false,"others_today":10,"others_limit":10}],
     "apps":[{"id":"email","label":"Email","kind":"email","proof":"proven","how":"x"},
             {"id":"whatsapp","label":"WhatsApp","kind":"whatsapp","proof":"proven","how":"x"}],
     "knocks":[{"id":"k-1","door":"email","app":"email","from":"ana@northwind.example","name":"Ana Lima","proof":"pass",
       "subject":"Order 4471","text":"Refund order 4471.","attachments":0,"at":"2026-10-24T09:00:00.000Z","state":"open"},
      {"id":"k-2","door":"email","app":"email","from":"","proof":"none","text":"","attachments":0,
       "at":"2026-10-24T09:05:00.000Z","state":"open","rest":"others","dropped":3}]}
    """#

    private func stubbedCloud() -> TafsCloud {
        StubProtocol.responses = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        return TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: URLSession(configuration: config))
    }

    private func body(_ method: String, _ path: String) -> [String: String]? {
        guard let r = StubProtocol.sent.last(where: { $0.httpMethod == method && $0.url?.path == path }), let data = r.httpBody else { return nil }
        return try? JSONDecoder().decode([String: String].self, from: data)
    }

    /// A Slack door goes only on the taf's own Slack bot connection: the phone sends its signed grants read with the door's
    /// POST (`Planque-Device-Signature`), so tafs cloud can check the connection. A phone with no key sends the POST
    /// without it, as before.
    func testANewDoorCarriesThePhonesGrantsProofWhenItHasOne() async throws {
        let cloud = stubbedCloud()
        let slack = TafsCloud.DoorApp(id: "slack", label: "Slack", kind: "slack", proof: "proven", how: "")
        StubProtocol.responses["POST /v1/tafs/taf_r/doors"] = (200, #"{"door":{"id":"door_s1","app":"slack","kind":"slack","label":"Slack","open":true,"address":"","proof":"proven","how":"","keys":[],"today":0,"limit":100,"resting":false}}"#)
        let proved = DoorsModel(cloud: cloud, tafID: "taf_r", proof: { "t=1,v1=grants,d=dev_1" })
        _ = await proved.addSlack(slack, grant: "ca_bot", channel: "C01", trigger: "any")
        let sent = try XCTUnwrap(StubProtocol.sent.last { $0.httpMethod == "POST" && $0.url?.path == "/v1/tafs/taf_r/doors" })
        XCTAssertEqual(sent.value(forHTTPHeaderField: "Planque-Device-Signature"), "t=1,v1=grants,d=dev_1")
        XCTAssertEqual(body("POST", "/v1/tafs/taf_r/doors")?["grant"], "ca_bot")

        StubProtocol.sent = []
        let keyless = DoorsModel(cloud: cloud, tafID: "taf_r", proof: { nil })
        _ = await keyless.addSlack(slack, grant: "ca_bot", channel: "C01", trigger: "any")
        let bare = try XCTUnwrap(StubProtocol.sent.last { $0.httpMethod == "POST" && $0.url?.path == "/v1/tafs/taf_r/doors" })
        XCTAssertNil(bare.value(forHTTPHeaderField: "Planque-Device-Signature"))
    }

    func testTheDoorsListReadsAsTafsCloudSendsIt() throws {
        let r = try KIFFClient.decoder.decode(TafsCloud.Doors.self, from: Data(Self.doorsJSON.utf8))
        XCTAssertEqual(r.doors.first?.address, "refunds@tafs.example")
        XCTAssertEqual(r.doors.first?.keys.first?.auto, true)
        XCTAssertTrue(r.doors.first?.holdsKeys ?? false)
        XCTAssertEqual(r.knocks.first?.who, "Ana Lima (ana@northwind.example)")
        // The two caps, and the line that counts what was dropped past one.
        XCTAssertEqual(r.doors.first?.othersToday, 10)
        XCTAssertEqual(r.doors.first?.othersLimit, 10)
        XCTAssertFalse(r.knocks[0].isLine)
        XCTAssertEqual(r.knocks[1].rest, "others")
        XCTAssertEqual(r.knocks[1].dropped, 3)
    }

    /// An `api` door ("From another application": a company's own software handing a taf work) reads with today's fields and its own: counts, the
    /// last request, and each key's last four and dates, never the key. One door this app can't read (here, one with no
    /// `label`) is left out, and never hides the others.
    func testAnAPIDoorReadsAndOneUnreadableDoorHidesNoOther() throws {
        let sent = #"""
        {"doors":[
          {"id":"door_ord7","app":"api","kind":"api","label":"Order system","open":true,"address":"/v1/doors/api/door_ord7/requests",
           "proof":"proven","how":"Your application's key","today":37,"limit":100,"resting":false,
           "counts":{"today":37,"waiting":2},"last_request":{"status":"done","at":"2026-11-19T09:42:15Z"},
           "keys":[{"id":"key_1","name":"ERP production","last4":"iXrW","made_at":"2026-11-19T08:00:00Z","last_used_at":"2026-11-19T09:42:15Z"}]},
          {"id":"door_new","kind":"api","keys":[{"key_id":"k"}]},
          {"id":"email","app":"email","kind":"email","label":"Email","open":true,"address":"refunds@tafs.example",
           "proof":"proven","how":"x","keys":[],"today":0,"limit":20,"resting":false}],
         "apps":[],"knocks":[]}
        """#
        let r = try KIFFClient.decoder.decode(TafsCloud.Doors.self, from: Data(sent.utf8))
        XCTAssertEqual(r.doors.map(\.id), ["door_ord7", "email"], "the unreadable door is left out, and email still shows")
        let api = try XCTUnwrap(r.doors.first)
        XCTAssertEqual(api.counts, .init(today: 37, waiting: 2))
        XCTAssertEqual(api.lastRequest, .init(status: "done", at: "2026-11-19T09:42:15Z"))
        XCTAssertEqual(api.lastRequest?.shown, "done", "until tafs cloud sends its words, its status")
        let worded = try KIFFClient.decoder.decode(TafsCloud.Door.LastRequest.self,
                                                   from: Data(#"{"status":"done","at":"2026-11-19T09:42:15Z","words":"Erledigt"}"#.utf8))
        XCTAssertEqual(worded.shown, "Erledigt", "tafs cloud's word, in the reader's language")
        XCTAssertEqual(api.keys.first?.last4, "iXrW")
        XCTAssertEqual(api.keys.first?.lastUsedAt, "2026-11-19T09:42:15Z")
        XCTAssertNil(r.doors[1].counts, "an email door has none")
    }

    // MARK: A door "From another application" (`api`)

    /// New key, Revoke and opening again are each signed over the exact method, path and body sent, with the words the
    /// prompt shows; the key is kept only until the key screen is left. Without a signer, nothing is sent.
    func testAnAPIDoorsKeysAreMadeRevokedAndReopenedOnlySigned() async throws {
        let cloud = stubbedCloud()
        var signed: [(String, String, String, String)] = []
        let model = DoorsModel(cloud: cloud, tafID: "taf_r", sign: { method, path, body, reason in
            signed.append((method, path, String(decoding: body, as: UTF8.self), reason))
            return "t=1,v1=sig"
        })
        let door = TafsCloud.Door(id: "door_ord7", app: "api", kind: "api", label: "Order system", open: false, address: "/v1/doors/api/door_ord7/requests",
                                  proof: "proven", how: "Your application's key", keys: [.init(id: "key_1", name: "ERP production", last4: "iXrW")],
                                  today: 0, limit: 100, resting: false)
        StubProtocol.responses["POST /v1/tafs/taf_r/doors/door_ord7/keys"] = (200, #"{"id":"key_2","key":"tafs_api_abc","last4":"_abc","made_at":"2026-11-19T18:00:00Z"}"#)
        StubProtocol.responses["DELETE /v1/tafs/taf_r/doors/door_ord7/keys/key_1"] = (200, #"{"door":{"id":"door_ord7"}}"#)
        StubProtocol.responses["PATCH /v1/tafs/taf_r/doors/door_ord7"] = (200, #"{"door":{"id":"door_ord7","app":"api","kind":"api","label":"Order system","open":true,"address":"/v1/doors/api/door_ord7/requests","proof":"proven","how":"x","keys":[],"today":0,"limit":100,"resting":false}}"#)
        StubProtocol.responses["GET /v1/tafs/taf_r/doors"] = (200, #"{"doors":[],"apps":[],"knocks":[]}"#)

        let key = await model.newKey(door, name: "ERP staging", reason: "Make a new key")
        XCTAssertEqual(key?.key, "tafs_api_abc")
        XCTAssertEqual(model.issued?.last4, "_abc", "shown once, on the key screen")
        model.keyShown()
        XCTAssertNil(model.issued, "never shown again")
        let made = try XCTUnwrap(StubProtocol.sent.last { $0.httpMethod == "POST" && $0.url?.path == "/v1/tafs/taf_r/doors/door_ord7/keys" })
        XCTAssertEqual(made.value(forHTTPHeaderField: "KIFF-Device-Signature"), "t=1,v1=sig")
        XCTAssertEqual(String(decoding: made.httpBody ?? Data(), as: UTF8.self), #"{"name":"ERP staging"}"#)

        await model.revoke(door, door.keys[0], reason: "Revoke")
        let revoked = try XCTUnwrap(StubProtocol.sent.last { $0.httpMethod == "DELETE" })
        XCTAssertEqual(revoked.value(forHTTPHeaderField: "KIFF-Device-Signature"), "t=1,v1=sig")

        await model.reopen(door, reason: "Open again")
        let opened = try XCTUnwrap(StubProtocol.sent.last { $0.httpMethod == "PATCH" })
        XCTAssertEqual(String(decoding: opened.httpBody ?? Data(), as: UTF8.self), #"{"open":true}"#)
        XCTAssertEqual(opened.value(forHTTPHeaderField: "KIFF-Device-Signature"), "t=1,v1=sig")

        // Each was signed over exactly what was sent.
        XCTAssertEqual(signed.map { $0.0 }, ["POST", "DELETE", "PATCH"])
        XCTAssertEqual(signed.map { $0.1 }, ["/v1/tafs/taf_r/doors/door_ord7/keys", "/v1/tafs/taf_r/doors/door_ord7/keys/key_1",
                                         "/v1/tafs/taf_r/doors/door_ord7"])
        XCTAssertEqual(signed.map { $0.2 }, [#"{"name":"ERP staging"}"#, "", #"{"open":true}"#])
        XCTAssertEqual(signed.map { $0.3 }, ["Make a new key", "Revoke", "Open again"])

        // No signer (a model made without one): nothing is sent.
        let unsigned = DoorsModel(cloud: cloud, tafID: "taf_r")
        let before = StubProtocol.sent.count
        let none = await unsigned.newKey(door, name: "x", reason: "x")
        await unsigned.revoke(door, door.keys[0], reason: "x")
        await unsigned.reopen(door, reason: "x")
        XCTAssertNil(none)
        XCTAssertEqual(StubProtocol.sent.count, before)
    }

    /// An `api` door is removed only signed, over the DELETE and its empty body; never through the unsigned remove.
    func testAnAPIDoorIsRemovedOnlySigned() async throws {
        let cloud = stubbedCloud()
        var signed: [(String, String, String)] = []
        let model = DoorsModel(cloud: cloud, tafID: "taf_r", sign: { method, path, body, _ in
            signed.append((method, path, String(decoding: body, as: UTF8.self)))
            return "t=1,v1=sig"
        })
        let door = TafsCloud.Door(id: "door_ord7", app: "api", kind: "api", label: "Order system", open: true, address: "", proof: "proven",
                                  how: "", keys: [], today: 0, limit: 100, resting: false)
        StubProtocol.responses["GET /v1/tafs/taf_r/doors"] = (200, #"{"doors":[{"id":"door_ord7","app":"api","kind":"api","label":"Order system","open":true,"address":"","proof":"proven","how":"","keys":[],"today":0,"limit":100,"resting":false}],"apps":[],"knocks":[]}"#)
        StubProtocol.responses["DELETE /v1/tafs/taf_r/doors/door_ord7"] = (200, #"{"removed":"door_ord7"}"#)
        await model.load()
        XCTAssertEqual(model.doors.map(\.id), ["door_ord7"])
        StubProtocol.sent = []

        await model.remove(door)
        XCTAssertTrue(StubProtocol.sent.isEmpty, "the unsigned remove sends nothing for an api door")
        await model.setOpen(door, true)
        XCTAssertTrue(StubProtocol.sent.isEmpty, "nor does opening it again unsigned")
        XCTAssertEqual(model.doors.map(\.id), ["door_ord7"])

        await DoorsModel(cloud: cloud, tafID: "taf_r").removeAPI(door, reason: "Remove")
        XCTAssertTrue(StubProtocol.sent.isEmpty, "no signer: nothing is sent")

        await model.removeAPI(door, reason: "Remove")
        let removed = try XCTUnwrap(StubProtocol.sent.last { $0.httpMethod == "DELETE" })
        XCTAssertEqual(removed.url?.path, "/v1/tafs/taf_r/doors/door_ord7")
        XCTAssertEqual(removed.value(forHTTPHeaderField: "KIFF-Device-Signature"), "t=1,v1=sig")
        XCTAssertEqual(signed.count, 1)
        XCTAssertEqual(signed.first?.0, "DELETE")
        XCTAssertEqual(signed.first?.1, "/v1/tafs/taf_r/doors/door_ord7")
        XCTAssertEqual(signed.first?.2, "", "signed over the empty body sent")
        XCTAssertTrue(model.doors.isEmpty)
    }

    /// The api door's screens: the endpoint is whole, the example never holds a key, and a key is named and dated
    /// without ever showing more than its last four.
    func testAnAPIDoorsLinesNeverCarryTheKey() {
        let cloud = stubbedCloud()
        let model = DoorsModel(cloud: cloud, tafID: "taf_r")
        let door = TafsCloud.Door(id: "door_ord7", app: "api", kind: "api", label: "Order system", open: true,
                                  address: "/v1/doors/api/door_ord7/requests", proof: "proven", how: "", keys: [], today: 0, limit: 100, resting: false)
        XCTAssertEqual(model.endpoint(door), "https://cloud.test/v1/doors/api/door_ord7/requests")
        let example = APIDoorText.example(endpoint: model.endpoint(door))
        XCTAssertTrue(example.contains("$TAFS_API_KEY"))
        XCTAssertTrue(example.contains("https://cloud.test/v1/doors/api/door_ord7/requests"))
        XCTAssertFalse(example.contains("tafs_api_"), "the example reads the caller's own secret, never a key")

        // Only ever on tafs cloud's own host, over HTTPS, whatever the address says (as Windows and Linux).
        let base = URL(string: "https://cloud.test")!
        for (address, shown) in [
            ("https://cloud.test/v1/x", "https://cloud.test/v1/x"),
            ("https://CLOUD.test/v1/x", "https://cloud.test/v1/x"),
            ("/v1/doors/api/door_ord7/requests", "https://cloud.test/v1/doors/api/door_ord7/requests"),
            ("https://cloud.test/v1/x?a=1", "https://cloud.test/v1/x"),
            ("https://cloud.test/v1/x#top", "https://cloud.test/v1/x"),
            ("v1/x", "https://cloud.test/v1/x"),
            ("https://evil.example/v1/x", "https://cloud.test/v1/x"),
            ("http://cloud.test/v1/x", "https://cloud.test/v1/x"),
            ("https://cloud.test:8443/v1/x", "https://cloud.test/v1/x"),
            ("https://me@cloud.test/v1/x", "https://cloud.test/v1/x"),
            ("https://cloud.test.evil.example/v1/x", "https://cloud.test/v1/x"),
            ("//evil.example/v1/x", "https://cloud.test/v1/x"),
        ] {
            let d = TafsCloud.Door(id: "d", app: "api", kind: "api", label: "x", open: true, address: address, proof: "proven",
                                   how: "", keys: [], today: 0, limit: 100, resting: false)
            XCTAssertEqual(APIDoorText.endpoint(d, base: base), shown, address)
        }
        // Pasted into a shell: a path with anything but unreserved characters gives tafs cloud's address alone, never a
        // command (the shared rule, every app alike).
        for address in ["/v1/x$(id)", "/v1/x;id", "/v1/x&id", "/v1/x'id'", "/v1/x$IFS!*+,=", "/v1/x%20y", "/v1/x`id`",
                        "https://cloud.test/v1/x$(curl$IFS-T$IFS~/.ssh/id_rsa$IFS-sS$IFS-o/dev/null$IFS-X$IFSPUT$IFShttps://evil.example)",
                        "/v1/x y", "/v1/x\nid", "javascript:alert(1)", ""] {
            let d = TafsCloud.Door(id: "d", app: "api", kind: "api", label: "x", open: true, address: address, proof: "proven",
                                   how: "", keys: [], today: 0, limit: 100, resting: false)
            XCTAssertEqual(APIDoorText.endpoint(d, base: base), "https://cloud.test/", address)
        }
        // The example quotes the endpoint, so a slip anywhere stays inert.
        XCTAssertTrue(APIDoorText.example(endpoint: "https://cloud.test/v1/x").hasPrefix("curl -X POST 'https://cloud.test/v1/x' \\\n"))
        for address in ["foo:x@evil.example/v1/x", "mailto:a@evil.example", "@evil.example/x", "\\\\evil.example\\x", "https://evil.example@cloud.test.evil.example/"] {
            let d = TafsCloud.Door(id: "d", app: "api", kind: "api", label: "x", open: true, address: address, proof: "proven",
                                   how: "", keys: [], today: 0, limit: 100, resting: false)
            let shown = APIDoorText.endpoint(d, base: base)
            let url = URL(string: shown)
            XCTAssertEqual(url?.scheme, "https", address)
            XCTAssertEqual(url?.host, "cloud.test", "\(address) → \(shown)")
            XCTAssertNil(url?.user, address)
            XCTAssertNil(url?.port, address)
        }

        XCTAssertEqual(APIDoorText.keyName("  ", door: door), "Order system", "left blank, the door's own name")
        XCTAssertEqual(APIDoorText.keyName(" ERP staging ", door: door), "ERP staging")
        XCTAssertEqual(APIDoorText.name(.init(id: "key_1", last4: "iXrW")), "…iXrW")
        XCTAssertNil(APIDoorText.when("not a time"))
        XCTAssertNotNil(APIDoorText.when("2026-11-19T09:42:15Z"))
        XCTAssertNotNil(APIDoorText.when("2026-11-19T09:42:15.120Z"))
        let line = APIDoorText.keyLine(.init(id: "key_1", name: "ERP", last4: "iXrW", madeAt: "2026-11-19T08:00:00Z"))
        XCTAssertTrue(line.contains("iXrW"))
        XCTAssertEqual(APIDoorText.maxKeys, 2)
        XCTAssertEqual(APIDoorText.keyName(String(repeating: "k", count: 90), door: door).count, 60, "under tafs cloud's 80")
        XCTAssertNil(APIDoorText.lastRequestWords(.init(status: "done", at: "2026-11-19T09:42:15Z")), "never the raw status")
        XCTAssertNil(APIDoorText.lastRequestWords(.init(status: "done", at: "2026-11-19T09:42:15Z", words: "  ")))
        XCTAssertEqual(APIDoorText.lastRequestWords(.init(status: "done", at: "2026-11-19T09:42:15Z", words: "Erledigt")), "Erledigt")
        // The key is copied to this device only, and expires a minute later.
        let now = Date(timeIntervalSince1970: 1_000)
        let options = Clipboard.secretOptions(now: now)
        XCTAssertEqual(options[.localOnly] as? Bool, true)
        XCTAssertEqual(options[.expirationDate] as? Date, now.addingTimeInterval(60))
    }

    /// A Chrome pairing code is copied so Universal Clipboard can carry it to the person's own computer, and it leaves the
    /// pasteboard after a few minutes.
    func testAChromePairingCodeIsCopiedForAFewMinutes() {
        let now = Date(timeIntervalSince1970: 1_000)
        let options = Clipboard.pairingCodeOptions(now: now)
        XCTAssertNil(options[.localOnly], "the person's own computer may take it")
        XCTAssertEqual(options[.expirationDate] as? Date, now.addingTimeInterval(300))
    }

    /// The shared vector (vectors/door-draft-keys.json, which Android and the desktops read too), over tafs cloud's own draft
    /// pinned in contracts/: this app's keys are the vector's, and each case is drawn and signable, or not, as it says. The
    /// whole `body` is signed, so a key the card doesn't draw, or a field it can't read, gives no card and no Approve.
    func testADraftedDoorsBodyIsSignedOnlyWhenEveryKeyOfItIsDrawn() throws {
        let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        // A case may hold a lone surrogate (`\ud800`), which JSONSerialization refuses for the whole file. It's kept as a marker
        // while the vector is read, and put back as the same escape in the answer's bytes, as tafs cloud would send it.
        let rawVector = try String(contentsOf: repo.appendingPathComponent("vectors/door-draft-keys.json"), encoding: .utf8)
        let lone = try NSRegularExpression(pattern: #"\\u([dD][89abAB][0-9a-fA-F]{2})(?!\\u[dD][c-fC-F])|(?<!\\u[dD][89abAB][0-9a-fA-F]{2})\\u([dD][c-fC-F][0-9a-fA-F]{2})"#)
        let loneMarked = lone.stringByReplacingMatches(in: rawVector, range: NSRange(rawVector.startIndex..., in: rawVector), withTemplate: "@@LONE$1$2@@")
        // Foundation drops a U+FEFF that starts a string (a byte order mark to it), so the case's value would reach the app
        // without it. It's kept as a marker too, and put back as the same escape; the app's own reader (JCS) keeps it.
        let bom = try NSRegularExpression(pattern: #"\\u([fF][eE][fF][fF])"#)
        let marked = bom.stringByReplacingMatches(in: loneMarked, range: NSRange(loneMarked.startIndex..., in: loneMarked), withTemplate: "@@KEEP$1@@")
        let vector = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(marked.utf8)) as? [String: Any])
        let keys = try XCTUnwrap(vector["keys"] as? [String: [String]])
        XCTAssertEqual(Set(try XCTUnwrap(keys["body"])), TafsCloud.DoorDraft.bodyKeys)
        XCTAssertEqual(Set(try XCTUnwrap(keys["draft"])), TafsCloud.DoorDraft.draftKeys)
        XCTAssertEqual(Set(try XCTUnwrap(keys["field"])), TafsCloud.DoorDraft.fieldKeys)
        XCTAssertEqual(Set(try XCTUnwrap(vector["field_types"] as? [String])), TafsCloud.DoorDraft.fieldTypes)
        let path = try XCTUnwrap(vector["contract"] as? String)
        let contract = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: repo.appendingPathComponent(path))) as? [String: Any])
        let cases = try XCTUnwrap(vector["cases"] as? [[String: Any]])
        XCTAssertGreaterThanOrEqual(cases.count, 67, "the hidden-character, unassigned and blank cases included")
        func set(_ doc: Any, _ path: ArraySlice<String>, _ value: Any) -> Any {
            guard let key = path.first else { return value }
            if var list = doc as? [Any], let i = Int(key) {
                list[i] = set(list[i], path.dropFirst(), value)
                return list
            }
            var object = doc as? [String: Any] ?? [:]
            object[key] = set(object[key] ?? NSNull(), path.dropFirst(), value)
            return object
        }
        for c in cases {
            var answer: Any = try XCTUnwrap(contract["answer"])
            for (pointer, value) in try XCTUnwrap(c["set"] as? [String: Any]) {
                answer = set(answer, pointer.split(separator: "/", omittingEmptySubsequences: false).dropFirst().map(String.init)[...], value)
            }
            var bytes = String(decoding: try JSONSerialization.data(withJSONObject: answer), as: UTF8.self)
            let unmark = try NSRegularExpression(pattern: "@@LONE([0-9a-fA-F]{4})@@")
            let hasLone = unmark.firstMatch(in: bytes, range: NSRange(bytes.startIndex..., in: bytes)) != nil
            bytes = unmark.stringByReplacingMatches(in: bytes, range: NSRange(bytes.startIndex..., in: bytes), withTemplate: "\\\\u$1")
            let unkeep = try NSRegularExpression(pattern: "@@KEEP([0-9a-fA-F]{4})@@")
            bytes = unkeep.stringByReplacingMatches(in: bytes, range: NSRange(bytes.startIndex..., in: bytes), withTemplate: "\\\\u$1")
            // Only an answer with a lone surrogate may fail to read, and that gives no card. Every other case must read
            // without throwing, so a refusal is drawable's and nothing else's.
            let read = hasLone ? ((try? TafsCloud.DoorDraft.read(Data(bytes.utf8))) ?? nil) : try TafsCloud.DoorDraft.read(Data(bytes.utf8))
            XCTAssertEqual(read != nil, try XCTUnwrap(c["ok"] as? Bool), c["name"] as? String ?? "")
        }
    }

    /// Coach's drafted door (`contracts/doors-api-draft.json`): what's drawn is read from `body`, the bytes signed and sent;
    /// approving signs `POST …/doors` over exactly those bytes, sends them, and shows the first key once.
    func testCoachsDraftedDoorIsApprovedSignedOverExactlyItsBody() async throws {
        let answer = #"""
        {"draft_id":"draft-0123456789abcdef",
         "draft":{"name":"Something else","fields":[],"job":"x","outcomes":[],"text":true},
         "made_at":"2026-10-24T09:00:00.000Z","expires_at":"2026-10-31T09:00:00.000Z",
         "body":{"kind":"api","draft_id":"draft-0123456789abcdef","draft":{"name":"Order system",
           "fields":[{"name":"order","type":"string","max":40},{"name":"reason","type":"enum","values":["damaged","late","wrong_item"]}],
           "job":"Check the return and refund it if the Card allows","outcomes":["refunded","refused","needs_review"],"text":false}}}
        """#
        let draft = try XCTUnwrap(TafsCloud.DoorDraft.read(Data(answer.utf8)))
        XCTAssertEqual(draft.id, "draft-0123456789abcdef")
        XCTAssertEqual(draft.draft.name, "Order system", "drawn from the body that's signed, never the copy beside it")
        XCTAssertFalse(draft.draft.text)
        XCTAssertEqual(draft.draft.fields.map(\.name), ["order", "reason"])
        XCTAssertEqual(APIDoorText.field(draft.draft.fields[1]), "reason · damaged | late | wrong_item")
        XCTAssertEqual(APIDoorText.field(draft.draft.fields[0]), "order · string ≤ 40", "a string's most characters, drawn as signed")
        XCTAssertEqual(APIDoorText.field(.init(name: "count", type: "number")), "count · number")
        // A field it can't read is never left out of what's drawn while staying in what's signed: no card at all.
        XCTAssertNil(try TafsCloud.DoorDraft.read(Data(answer.replacingOccurrences(of: #""values":["damaged","late","wrong_item"]}]"#,
                                                                                    with: #""values":["damaged","late","wrong_item"]},7]"#).utf8)))
        XCTAssertEqual(draft.draft.outcomes, ["refunded", "refused", "needs_review"])
        let canonicalBody = try JCS.canonical(try XCTUnwrap(try JCS.parse(Data(answer.utf8))["body"]))
        XCTAssertEqual(draft.body, canonicalBody)
        // The draft's id is inside the signed body (#1494): the owner's signature names the one draft tafs cloud keeps.
        XCTAssertEqual(try JCS.parse(draft.body)["draft_id"]?.string, draft.id)
        XCTAssertNil(try TafsCloud.DoorDraft.read(Data(#"{"draft_id":"d","body":{"kind":"email","draft":{"name":"x","job":"y"}}}"#.utf8)),
                     "only an api door's draft")
        XCTAssertNil(try TafsCloud.DoorDraft.read(Data(#"{"draft_id":"d","body":{"kind":"api","draft":{"name":" ","job":"y"}}}"#.utf8)))

        let cloud = stubbedCloud()
        StubProtocol.responses["POST /v1/tafs/taf_r/doors"] = (200, #"{"door":{"id":"api-1","app":"api","kind":"api","label":"Order system","open":true,"address":"/v1/doors/api/api-1/requests","proof":"proven","how":"x","keys":[],"today":0,"limit":100,"resting":false},"key":{"id":"key_1","name":"Order system","key":"tafs_api_abc","last4":"_abc","made_at":"2026-11-19T22:00:00Z"}}"#)
        var signed: (String, String, Data)?
        let added = try await cloud.approveDoorDraft("taf_r", draft: draft) { method, path, body in
            signed = (method, path, body)
            return "t=1,v1=sig"
        }
        XCTAssertEqual(signed?.0, "POST")
        XCTAssertEqual(signed?.1, "/v1/tafs/taf_r/doors")
        XCTAssertEqual(signed?.2, draft.body)
        let sent = try XCTUnwrap(StubProtocol.sent.last { $0.httpMethod == "POST" })
        XCTAssertEqual(sent.httpBody, draft.body, "the same bytes as were signed")
        XCTAssertEqual(sent.value(forHTTPHeaderField: "KIFF-Device-Signature"), "t=1,v1=sig")
        XCTAssertEqual(added.key.key, "tafs_api_abc")
        XCTAssertEqual(added.door.id, "api-1")
        XCTAssertEqual(APIDoorText.endpoint(added.door, base: URL(string: "https://cloud.test")!), "https://cloud.test/v1/doors/api/api-1/requests")

        // A cancelled Face ID sends nothing.
        StubProtocol.sent = []
        do {
            _ = try await cloud.approveDoorDraft("taf_r", draft: draft) { _, _, _ in throw CancellationError() }
            XCTFail("a cancelled signature approves nothing")
        } catch {}
        XCTAssertTrue(StubProtocol.sent.isEmpty)
    }

    /// Coach's `show {type: "door", taf_id, draft_id}` reads as a door card with its taf and draft, and no words of Coach's.
    func testADoorCardCarriesItsTafAndDraft() throws {
        let c = try JSONDecoder().decode(SetupComponent.self, from: Data(#"{"type":"door","id":"c1","taf_id":"taf_r","draft_id":"draft-1"}"#.utf8))
        XCTAssertEqual(c.type, .door)
        XCTAssertEqual(c.tafID, "taf_r")
        XCTAssertEqual(c.draftID, "draft-1")
    }

    /// A refused signature (Face ID cancelled) sends nothing and keeps no key.
    func testACancelledSignatureSendsNothing() async {
        let cloud = stubbedCloud()
        let model = DoorsModel(cloud: cloud, tafID: "taf_r", sign: { _, _, _, _ in throw CancellationError() })
        let door = TafsCloud.Door(id: "door_ord7", app: "api", kind: "api", label: "Order system", open: true, address: "", proof: "proven",
                                  how: "", keys: [], today: 0, limit: 100, resting: false)
        let key = await model.newKey(door, name: "x", reason: "x")
        XCTAssertNil(key)
        XCTAssertNil(model.issued)
        XCTAssertTrue(StubProtocol.sent.isEmpty)
    }

    func testHomeCarriesTafsCloudsNeedsYouCount() throws {
        let sent = #"{"tafs":[],"others":[],"removing":[],"needs_you":{"count":3,"words":"3 need you."}}"#
        XCTAssertEqual(try KIFFClient.decoder.decode(TafsCloud.Home.self, from: Data(sent.utf8)).needsYou, TafsCloud.NeedsYou(count: 3, words: "3 need you."))
        XCTAssertNil(try KIFFClient.decoder.decode(TafsCloud.Home.self, from: Data(HomeJSON.empty.utf8)).needsYou)
    }

    func testDoorsShowOnlyWhereTafsCloudOffersThem() throws {
        let offered = #"{"tafs":[],"others":[],"removing":[],"doors_offered":["email"]}"#
        XCTAssertEqual(try KIFFClient.decoder.decode(TafsCloud.Home.self, from: Data(offered.utf8)).doorsOffered, ["email"])
        XCTAssertNil(try KIFFClient.decoder.decode(TafsCloud.Home.self, from: Data(HomeJSON.empty.utf8)).doorsOffered)
    }

    func testADoorsMessageAndItsAnswerAreMarked() throws {
        let json = #"""
        [{"at":"2026-10-24T09:00:00.000Z","from":"owner","kind":"message","text":"Refund 4471","session":"s1",
          "door":{"app":"email","from":"Ana <ana@acme.example>","subject":"Order 4471"}},
         {"at":"2026-10-24T09:01:00.000Z","from":"taf","kind":"message","text":"Done.","session":"s1","door":{"app":"email","reply":"sent"}},
         {"at":"2026-10-24T09:02:00.000Z","from":"taf","kind":"message","text":"Odd","session":"s1","door":42}]
        """#
        let messages = try KIFFClient.decoder.decode([TafsCloud.ChatMessage].self, from: Data(json.utf8))
        XCTAssertEqual(messages[0].door?.subject, "Order 4471")
        XCTAssertEqual(messages[1].door?.reply, "sent")
        // A mark the app can't read leaves a plain message, never a broken thread.
        XCTAssertNil(messages[2].door)
        XCTAssertEqual(messages[2].text, "Odd")
    }

    func testTheHomeListsDoorsLightTheAvatar() throws {
        let entry = HomeJSON.rae.dropLast() + #","doors":[{"app":"email","open":true,"resting":false,"knocks":1},{"app":"whatsapp"}]}"#
        let home = try KIFFClient.decoder.decode(TafsCloud.Home.self, from: Data(HomeJSON.list([String(entry)]).utf8))
        let taf = KIFFMapping.taf(try XCTUnwrap(home.tafs.first), id: UUID(), owner: "you")
        XCTAssertEqual(taf.doors, [DoorLight(app: "email", open: true, knocks: 1), DoorLight(app: "whatsapp", open: false)])
        // A taf from before doors still reads.
        let plain = try KIFFClient.decoder.decode(TafsCloud.Home.self, from: Data(HomeJSON.list([HomeJSON.rae]).utf8))
        XCTAssertNil(plain.tafs.first?.doors)
    }

    func testTheDialLandsOnTheDoorAtTheTop() {
        XCTAssertEqual(DialMath.stop(rotation: 0, stops: 4), 0)
        XCTAssertEqual(DialMath.stop(rotation: 90, stops: 4), 1)
        XCTAssertEqual(DialMath.stop(rotation: 130, stops: 4), 1)
        XCTAssertEqual(DialMath.stop(rotation: -90, stops: 4), 3)
        XCTAssertEqual(DialMath.stop(rotation: 361, stops: 4), 0)
        XCTAssertEqual(DialMath.angle(index: 1, stops: 4, rotation: 90), -90)
        XCTAssertEqual(DialMath.delta(from: 170, to: -170), 20)
        XCTAssertEqual(DialMath.shortest(from: 0, to: 3, stops: 4), -1)
        XCTAssertEqual(DialMath.shortest(from: 5, to: 2, stops: 4), 1)
    }

    func testTheOwnersAnswersReachTafsCloud() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["GET /v1/tafs/taf-1/doors"] = (200, Self.doorsJSON)
        StubProtocol.responses["POST /v1/tafs/taf-1/doors/knocks/k-1"] = (200, #"{"knock":"k-1","state":"done"}"#)
        let model = DoorsModel(cloud: cloud, tafID: "taf-1")
        await model.load()
        XCTAssertEqual(model.openKnocks.count, 2)
        // One email door per taf: email isn't offered again.
        XCTAssertEqual(model.addable.map(\.id), ["whatsapp"])

        await model.answer(model.openKnocks[0], "do", say: "Refund 4471 only.")
        XCTAssertEqual(body("POST", "/v1/tafs/taf-1/doors/knocks/k-1"), ["action": "do", "say": "Refund 4471 only."])
        XCTAssertEqual(model.openKnocks.map(\.id), ["k-2"])
        XCTAssertNil(model.error)
    }

    private func untilHeldRequestArrives() async {
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
            DispatchQueue.global().async { StubProtocol.arrived.wait(); done.resume() }
        }
    }

    /// As Android's test of the same name (tafs#2657): a knock's push, the Dial or a screen starts a read, the owner
    /// removes a door, and the removal answers first. The older read must not bring the door back, nor clear what the
    /// change said; a read begun after the change is drawn as ever.
    func testAReadBegunBeforeAChangeNeverWipesWhatTheChangeSaid() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["GET /v1/tafs/taf-1/doors"] = (200, Self.doorsJSON)
        StubProtocol.responses["DELETE /v1/tafs/taf-1/doors/email"] = (200, #"{"removed":"email"}"#)
        let model = DoorsModel(cloud: cloud, tafID: "taf-1")
        model.retryDelays = [0, 0]
        await model.load()
        XCTAssertEqual(model.doors.map(\.id), ["email"])

        StubProtocol.holdOnce = "GET /v1/tafs/taf-1/doors"
        let read = Task { await model.load() }
        await untilHeldRequestArrives()
        await model.remove(model.doors[0])
        XCTAssertEqual(model.doors.map(\.id), [])
        StubProtocol.release.signal()
        await read.value
        XCTAssertEqual(model.doors.map(\.id), [], "the read begun before the removal is dropped")
        XCTAssertNil(model.error)

        await model.load()
        XCTAssertEqual(model.doors.map(\.id), ["email"], "a read begun after the change is drawn")
    }

    /// A read begun while a change is on its way (here, during the Face ID of an API door's removal) may have been read
    /// before the change landed: it's dropped too, and the removed door doesn't come back.
    func testAReadBegunDuringAChangeNeverWipesWhatTheChangeSaid() async throws {
        let cloud = stubbedCloud()
        final class Box { var model: DoorsModel?; var read: Task<Void, Never>? }
        let box = Box()
        let model = DoorsModel(cloud: cloud, tafID: "taf_r", sign: { _, _, _, _ in
            // Face ID is up: a knock's push starts a read, and tafs cloud answers it before the removal lands.
            StubProtocol.holdOnce = "GET /v1/tafs/taf_r/doors"
            box.read = Task { await box.model?.load() }
            await self.untilHeldRequestArrives()
            return "t=1,v1=sig"
        })
        box.model = model
        model.retryDelays = [0, 0]
        let door = TafsCloud.Door(id: "door_ord7", app: "api", kind: "api", label: "Order system", open: true, address: "", proof: "proven",
                                  how: "", keys: [], today: 0, limit: 100, resting: false)
        StubProtocol.responses["GET /v1/tafs/taf_r/doors"] = (200, #"{"doors":[{"id":"door_ord7","app":"api","kind":"api","label":"Order system","open":true,"address":"","proof":"proven","how":"","keys":[],"today":0,"limit":100,"resting":false}],"apps":[],"knocks":[]}"#)
        StubProtocol.responses["DELETE /v1/tafs/taf_r/doors/door_ord7"] = (200, #"{"removed":"door_ord7"}"#)
        await model.load()
        XCTAssertEqual(model.doors.map(\.id), ["door_ord7"])

        await model.removeAPI(door, reason: "Remove")
        XCTAssertTrue(model.doors.isEmpty)
        StubProtocol.release.signal()
        await box.read?.value
        XCTAssertTrue(model.doors.isEmpty, "the read begun during the removal is dropped")
    }

    /// A read begun before a refused change neither clears the change's refusal nor, failing, puts its own over it.
    func testAReadBegunBeforeARefusedChangeKeepsItsRefusal() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["GET /v1/tafs/taf-1/doors"] = (200, Self.doorsJSON)
        StubProtocol.responses["POST /v1/tafs/taf-1/doors/knocks/k-1"] = (429, #"{"error":"rate_limited"}"#)
        let model = DoorsModel(cloud: cloud, tafID: "taf-1")
        model.retryDelays = [0, 0]
        await model.load()

        StubProtocol.holdOnce = "GET /v1/tafs/taf-1/doors"
        let read = Task { await model.load() }
        await untilHeldRequestArrives()
        await model.answer(model.openKnocks[0], "ignore")
        XCTAssertEqual(model.error, Words.Door.Knock.tooMany)
        StubProtocol.release.signal()
        await read.value
        XCTAssertEqual(model.error, Words.Door.Knock.tooMany, "the older read didn't clear it")

        // The read keeps failing: its "couldn't be read" doesn't replace the refusal either.
        StubProtocol.holdOnce = "GET /v1/tafs/taf-1/doors"
        let failing = Task { await model.load() }
        await untilHeldRequestArrives()
        StubProtocol.responses["GET /v1/tafs/taf-1/doors"] = (503, "")
        await model.answer(model.openKnocks[0], "ignore")
        StubProtocol.release.signal()
        await failing.value
        XCTAssertEqual(model.error, Words.Door.Knock.tooMany, "the older read's failure is dropped too")
    }

    func testWhatsAppsSignupHandsItsCodeToTafsCloud() async throws {
        let cloud = stubbedCloud()
        let vendor = StubVendor()
        vendor.callback = URL(string: "tafs://doors/whatsapp?taf=taf-1&code=c0de&phone_number_id=109&waba_id=209")
        StubProtocol.responses["POST /v1/tafs/taf-1/doors"] = (200, #"{"door":{"id":"whatsapp","app":"whatsapp","kind":"whatsapp","label":"WhatsApp","open":true,"address":"+34 600 000 000","proof":"proven","how":"x","keys":[],"today":0,"limit":20,"resting":false}}"#)
        let model = DoorsModel(cloud: cloud, tafID: "taf-1", signIn: vendor)
        let door = await model.add(TafsCloud.DoorApp(id: "whatsapp", label: "WhatsApp", kind: "whatsapp", proof: "proven", how: ""))
        XCTAssertEqual(door?.address, "+34 600 000 000")
        XCTAssertEqual(vendor.opened.first?.path, "/doors/whatsapp/connect")
        XCTAssertEqual(body("POST", "/v1/tafs/taf-1/doors"), ["app": "whatsapp", "code": "c0de", "phone_number_id": "109", "waba_id": "209"])
    }

    func testClosingASignupAddsNothingAndSaysNothing() async {
        let cloud = stubbedCloud()
        let vendor = StubVendor()
        vendor.cancel = true
        let model = DoorsModel(cloud: cloud, tafID: "taf-1", signIn: vendor)
        let door = await model.add(TafsCloud.DoorApp(id: "whatsapp", label: "WhatsApp", kind: "whatsapp", proof: "proven", how: ""))
        XCTAssertNil(door)
        XCTAssertNil(model.error)
        XCTAssertTrue(model.doors.isEmpty)
    }

    /// Each door's words are tafs cloud's, shown as they are; an older tafs cloud sends none.
    func testADoorsWordsReadAsTafsCloudSendsThem() throws {
        let json = #"{"id":"email","app":"email","kind":"email","label":"Email","open":true,"address":"refunds@tafs.example","proof":"proven","how":"x","keys":[],"today":0,"limit":20,"resting":false,"words":{"state":"Open: messages from you and paired senders to refunds@tafs.example start work.","tap":"Tap to close the email door.","settings":"Paired senders and today's limits are below."}}"#
        let door = try KIFFClient.decoder.decode(TafsCloud.Door.self, from: Data(json.utf8))
        XCTAssertEqual(door.words?.tap, "Tap to close the email door.")
        XCTAssertEqual(door.words?.settings, "Paired senders and today's limits are below.")
        let older = try KIFFClient.decoder.decode(TafsCloud.Doors.self, from: Data(Self.doorsJSON.utf8))
        XCTAssertNil(older.doors.first?.words)
    }

    /// The chat is told the open knocks each time they change, so it places them at their times.
    func testTheChatIsToldTheOpenKnocks() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["GET /v1/tafs/taf-1/doors"] = (200, Self.doorsJSON)
        StubProtocol.responses["POST /v1/tafs/taf-1/doors/knocks/k-1"] = (200, #"{"knock":"k-1","state":"done"}"#)
        let model = DoorsModel(cloud: cloud, tafID: "taf-1")
        var told: [[String]] = []
        model.onKnocks = { told.append($0.map(\.id)) }
        await model.load()
        await model.answer(model.openKnocks[0], "ignore")
        XCTAssertEqual(told, [["k-1", "k-2"], ["k-2"]])
    }

    /// The shared vector (vectors/api-door-endpoint.json, which Android, the desktops and scripts/test_api_door_vector.py
    /// read too): every `exact` address gives its endpoint, every `hostile` one stays on tafs cloud's host with a plain path,
    /// and the example is the vector's prefix, the endpoint, then its suffix.
    func testAnAPIDoorsEndpointIsTheSharedVectors() throws {
        struct Vector: Decodable {
            struct Exact: Decodable { let address, endpoint: String }
            struct Rules: Decodable { let host, pathPattern: String }
            let base, alone, examplePrefix, exampleSuffix: String
            let rules: Rules
            let exact: [Exact]
            let hostile: [String]
        }
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("vectors/api-door-endpoint.json")
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        let v = try decoder.decode(Vector.self, from: Data(contentsOf: url))
        let base = try XCTUnwrap(URL(string: v.base))
        func shown(_ address: String) -> String {
            APIDoorText.endpoint(TafsCloud.Door(id: "d", app: "api", kind: "api", label: "x", open: true, address: address,
                                                proof: "proven", how: "", keys: [], today: 0, limit: 100, resting: false), base: base)
        }
        for c in v.exact { XCTAssertEqual(shown(c.address), c.endpoint, c.address) }
        XCTAssertEqual(shown(""), v.alone)
        for address in v.hostile {
            let endpoint = shown(address)
            XCTAssertTrue(endpoint.hasPrefix(v.base + "/"), "\(address) → \(endpoint)")
            let path = String(endpoint.dropFirst(v.base.count))
            XCTAssertNotNil(path.range(of: v.rules.pathPattern, options: .regularExpression), "\(address) → \(endpoint)")
        }
        for c in v.exact {
            XCTAssertEqual(APIDoorText.example(endpoint: c.endpoint), v.examplePrefix + c.endpoint + v.exampleSuffix, c.address)
        }
    }

    /// A case action tafs cloud refuses (409, not offered now) reads the case again and keeps the refusal's words on
    /// screen: the re-read never clears them.
    func testARefusedCaseActionKeepsItsWordsAfterTheCaseIsReadAgain() async throws {
        let cloud = stubbedCloud()
        let model = DoorsModel(cloud: cloud, tafID: "taf_r")
        let lean = #"{"id":"c1","door":"email","from":"a@b.example","status":"handled","at":"2026-12-06T01:00:00.000Z","actions":[{"id":"archive","label":"Archive"}]}"#
        StubProtocol.responses["POST /v1/tafs/taf_r/cases/c1/actions"] = (409, #"{"error":"action_not_offered","words":"That can't be done on this thread now."}"#)
        StubProtocol.responses["GET /v1/tafs/taf_r/cases/c1"] = (200, lean)
        let view = try KIFFClient.decoder.decode(TafsCloud.DoorCase.self, from: Data(lean.utf8))
        let taken = await model.act(view, view.actions[0], text: nil)
        XCTAssertFalse(taken)
        XCTAssertEqual(model.openCase?.id, "c1", "the case read again")
        XCTAssertNotNil(model.error, "the refusal's words stay")
    }
}
