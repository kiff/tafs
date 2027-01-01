import CryptoKit
import XCTest
@testable import Tafs

/// A computer's asks (design/add-this-mac.md): which ones the phone draws and signs, and as which act, as every phone does
/// (vectors/asks-act.json, the cases Android's AsksTest reads too).
final class AsksTests: XCTestCase {
    /// A computer's open request stands first on the "Needs you" tab whatever the tab shows, the brief too: the one view of the
    /// requests (`ComputerAsks`) is the first thing inside the scroll of each screen the tab shows, the brief and Needs you's
    /// list (opened from the brief too), so a request runs out under no brief and a tall one scrolls with its page, Approve in
    /// reach. Fails when a screen draws it later, outside its scroll, or draws a request card of its own.
    func testAComputersRequestIsTheFirstThingInEachScreensScroll() throws {
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        func first(in file: String, before line: String) throws {
            let source = try String(contentsOf: views.appendingPathComponent(file), encoding: .utf8)
            let scroll = try XCTUnwrap(source.range(of: "ScrollView {"), "\(file): its scroll")
            let asks = try XCTUnwrap(source.range(of: "ComputerAsks()"), "\(file): the requests")
            let next = try XCTUnwrap(source.range(of: line), "\(file): its first line")
            XCTAssertLessThan(scroll.lowerBound, asks.lowerBound, "\(file): the requests inside its scroll")
            XCTAssertLessThan(asks.lowerBound, next.lowerBound, "\(file): the requests before \(line)")
            XCTAssertFalse(source.contains("ComputerAskCard(") && file != "NeedsYouView.swift", "\(file): no request card of its own")
        }
        try first(in: "BriefView.swift", before: "header(brief)")
        try first(in: "NeedsYouView.swift", before: "Words.NeedsYou.title")
        // Each screen reads them as it opens and while it's open, not only on a silent push.
        for file in ["BriefView.swift", "NeedsYouView.swift"] {
            let source = try String(contentsOf: views.appendingPathComponent(file), encoding: .utf8)
            XCTAssertTrue(source.contains(".readsComputerAsks(model)"), "\(file) reads a computer's requests itself")
        }
        let needsYou = try String(contentsOf: views.appendingPathComponent("NeedsYouView.swift"), encoding: .utf8)
        XCTAssertEqual(needsYou.components(separatedBy: "ComputerAskCard(").count, 2, "a request card drawn in one place, `ComputerAsks`")
        let list = try XCTUnwrap(needsYou.components(separatedBy: "struct NeedsYouView: View {").last)
        XCTAssertFalse(list.contains("ComputerAskCard("), "Needs you's list draws no request card of its own")
    }

    private func vector() throws -> [String: Any] {
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let data = try Data(contentsOf: root.appendingPathComponent("vectors/asks-act.json"))
        return try XCTUnwrap(try JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    private func ask(_ c: [String: Any]) -> Ask {
        Ask(id: "a", method: c["method"] as? String ?? "", url: c["url"] as? String ?? "", body: c["body"] as? String ?? "",
            bodySha256: c["body_sha256"] as? String ?? "")
    }

    private func act(_ a: [String: Any]) -> AskAct? {
        let text = { (key: String) in a[key] as? String ?? "" }
        let n = (a["version"] as? NSNumber)?.intValue ?? -1
        switch text("kind") {
        case "confirm_draft": return .confirmDraft(draft: text("draft"))
        case "new_card": return .newCard
        case "extra_room": return .extraRoom(card: text("card"))
        case "switch": return .switchTo(taf: text("taf"), version: n)
        case "live": return .live(taf: text("taf"), version: n)
        case "trial_install": return .trialInstall(taf: text("taf"))
        case "approve_once": return .approveOnce(exception: text("exception"))
        default: return nil
        }
    }

    func testEveryAskTheVectorDrawsIsReadAsItsActOnItsOwnServicesHost() throws {
        let v = try vector()
        let kiff = try XCTUnwrap(URL(string: try XCTUnwrap(v["kiff"] as? String)))
        let tafs = try XCTUnwrap(URL(string: try XCTUnwrap(v["tafs"] as? String)))
        let kinds = try XCTUnwrap(v["act_kinds"] as? [String])
        XCTAssertEqual(kinds.count, 6, "the six acts a phone has a screen for")
        let drawn = try XCTUnwrap(v["drawn"] as? [[String: Any]])
        XCTAssertGreaterThanOrEqual(drawn.count, 9)
        for c in drawn {
            let want = try XCTUnwrap(act(try XCTUnwrap(c["act"] as? [String: Any])), "a kind this phone knows")
            XCTAssertEqual(Asks.act(ask(c), kiff: kiff, tafs: tafs), want, c["url"] as? String ?? "")
            XCTAssertEqual(Asks.act(ask(c), kiff: kiff, tafs: tafs)?.onKIFF, (c["url"] as? String ?? "").hasPrefix(kiff.absoluteString))
        }
        let never = try XCTUnwrap(v["never_drawn"] as? [[String: Any]])
        XCTAssertGreaterThanOrEqual(never.count, 28)
        for c in never {
            XCTAssertNil(Asks.act(ask(c), kiff: kiff, tafs: tafs), "\(c["why"] as? String ?? ""): \(c["url"] as? String ?? "")")
        }
    }

    /// A held call's Approve once (the design for approving from a computer, §1): KIFF's route with no body, as Android reads
    /// it. The phone reads the held call itself, by its id, and signs its own answer.
    func testApproveOnceIsKIFFsRouteWithNoBodyAndNothingElseOfTheHeldCall() {
        let kiff = URL(string: "https://api.kiff.dev")!, tafs = URL(string: "https://cloud.tafs.kiff.dev")!
        let empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        func ask(_ url: String, _ body: String = "", sha: String? = nil) -> Ask {
            let hash = sha ?? SHA256.hash(data: Data(body.utf8)).map { String(format: "%02x", $0) }.joined()
            return Ask(id: "a", method: "POST", url: url, body: body, bodySha256: hash)
        }
        XCTAssertEqual(Asks.act(ask("https://api.kiff.dev/v1/me/card-exceptions/ce_1/approve-once", sha: empty), kiff: kiff, tafs: tafs),
                       .approveOnce(exception: "ce_1"))
        XCTAssertTrue(AskAct.approveOnce(exception: "ce_1").onKIFF)
        // Any body, even one whose hash matches, is the computer's words: never drawn.
        for body in ["{}", "null", " ", "\n"] {
            XCTAssertNil(Asks.act(ask("https://api.kiff.dev/v1/me/card-exceptions/ce_1/approve-once", body), kiff: kiff, tafs: tafs), body)
        }
        // The held call's other routes, its read, tafs cloud's host, an empty or dot id: never drawn.
        for url in ["https://api.kiff.dev/v1/me/card-exceptions/ce_1/reject", "https://api.kiff.dev/v1/me/card-exceptions/ce_1/change-card",
                    "https://api.kiff.dev/v1/me/card-exceptions/ce_1/allow-draft", "https://api.kiff.dev/v1/me/card-exceptions/ce_1",
                    "https://cloud.tafs.kiff.dev/v1/me/card-exceptions/ce_1/approve-once", "https://api.kiff.dev/v1/me/card-exceptions//approve-once",
                    "https://api.kiff.dev/v1/me/card-exceptions/../approve-once", "https://api.kiff.dev/v2/me/card-exceptions/ce_1/approve-once"] {
            XCTAssertNil(Asks.act(ask(url), kiff: kiff, tafs: tafs), url)
        }
    }

    /// A Coach connection's approve, asked by a computer (3.1): drawn only on planque's own host, only as its approve route,
    /// only with a body of hashes in exactly its JCS bytes (KIFF's `GrantApproveAskable`). As Android's AsksTest.
    func testAConnectionsApproveIsPlanquesRouteWithItsJCSHashesOnly() throws {
        let kiff = URL(string: "https://api.kiff.dev")!, tafs = URL(string: "https://cloud.tafs.kiff.dev")!
        let planque = URL(string: "https://planque.kiff.dev")!
        let d = String(repeating: "a", count: 64), h = String(repeating: "b", count: 64), w = String(repeating: "c", count: 64)
        func ask(_ url: String, _ body: String) -> Ask {
            Ask(id: "a", method: "POST", url: url, body: body,
                bodySha256: SHA256.hash(data: Data(body.utf8)).map { String(format: "%02x", $0) }.joined())
        }
        let url = "https://planque.kiff.dev/v1/accounts/t1/grants/grt_AbCdEfGhIjKlMnOp/approve"
        XCTAssertEqual(Asks.act(ask(url, #"{"digest":"\#(d)"}"#), kiff: kiff, tafs: tafs, planque: planque),
                       .planqueGrant(tenant: "t1", grant: "grt_AbCdEfGhIjKlMnOp"))
        // A grant with a profile: the profile's own hash alone (KIFF's words are this phone's to read and sign).
        XCTAssertEqual(Asks.act(ask(url, #"{"digest":"\#(d)","kiff_profile":{"profile_sha256":"\#(h)"}}"#),
                                kiff: kiff, tafs: tafs, planque: planque), .planqueGrant(tenant: "t1", grant: "grt_AbCdEfGhIjKlMnOp"))
        XCTAssertFalse(AskAct.planqueGrant(tenant: "t1", grant: "g").onKIFF)
        XCTAssertTrue(AskAct.planqueGrant(tenant: "t1", grant: "g").onPlanque)
        // A new sign-in (`connect-fresh`): the same body with the hash of the list it brings back, never on an approve, and an
        // approve's body without the hash is never a new sign-in.
        let fresh = "https://planque.kiff.dev/v1/accounts/t1/grants/grt_AbCdEfGhIjKlMnOp/connect-fresh"
        let list = String(repeating: "e", count: 64)
        XCTAssertEqual(Asks.act(ask(fresh, #"{"digest":"\#(d)","with_sha256":"\#(list)"}"#), kiff: kiff, tafs: tafs, planque: planque),
                       .planqueFresh(tenant: "t1", grant: "grt_AbCdEfGhIjKlMnOp"))
        XCTAssertEqual(Asks.act(ask(fresh, #"{"digest":"\#(d)","kiff_profile":{"profile_sha256":"\#(h)"},"with_sha256":"\#(list)"}"#),
                                kiff: kiff, tafs: tafs, planque: planque), .planqueFresh(tenant: "t1", grant: "grt_AbCdEfGhIjKlMnOp"))
        XCTAssertNil(Asks.act(ask(fresh, #"{"digest":"\#(d)"}"#), kiff: kiff, tafs: tafs, planque: planque), "a new sign-in with no list")
        XCTAssertNil(Asks.act(ask(url, #"{"digest":"\#(d)","with_sha256":"\#(list)"}"#), kiff: kiff, tafs: tafs, planque: planque),
                     "an approve with a list")
        XCTAssertNil(Asks.act(ask(fresh, #"{"digest":"\#(d)","with_sha256":"\#(list.uppercased())"}"#), kiff: kiff, tafs: tafs, planque: planque),
                     "a hash that isn't one")
        XCTAssertNil(Asks.act(ask(fresh, #"{"with_sha256":"\#(list)","digest":"\#(d)"}"#), kiff: kiff, tafs: tafs, planque: planque),
                     "not in JCS bytes")
        XCTAssertTrue(AskAct.planqueFresh(tenant: "t1", grant: "g").onPlanque)
        XCTAssertFalse(AskAct.planqueFresh(tenant: "t1", grant: "g").onKIFF)
        let parts = try XCTUnwrap(Asks.freshParts(#"{"digest":"\#(d)","with_sha256":"\#(list)"}"#))
        XCTAssertEqual(String(decoding: parts.approve, as: UTF8.self), #"{"digest":"\#(d)"}"#)
        XCTAssertEqual(parts.with, list)
        // The yes over the account a computer's new sign-in landed on (`connect-landed`): the same body with the hash of what
        // the computer drew, read as a new sign-in's is; never on an approve or a new sign-in, and never with a list's hash.
        let landed = "https://planque.kiff.dev/v1/accounts/t1/grants/grt_AbCdEfGhIjKlMnOp/connect-landed"
        XCTAssertEqual(Asks.act(ask(landed, #"{"digest":"\#(d)","landed_sha256":"\#(list)"}"#), kiff: kiff, tafs: tafs, planque: planque),
                       .planqueLanded(tenant: "t1", grant: "grt_AbCdEfGhIjKlMnOp"))
        XCTAssertEqual(Asks.act(ask(landed, #"{"digest":"\#(d)","kiff_profile":{"profile_sha256":"\#(h)"},"landed_sha256":"\#(list)"}"#),
                                kiff: kiff, tafs: tafs, planque: planque), .planqueLanded(tenant: "t1", grant: "grt_AbCdEfGhIjKlMnOp"))
        XCTAssertNil(Asks.act(ask(landed, #"{"digest":"\#(d)"}"#), kiff: kiff, tafs: tafs, planque: planque), "a landed yes with no hash")
        XCTAssertNil(Asks.act(ask(landed, #"{"digest":"\#(d)","with_sha256":"\#(list)"}"#), kiff: kiff, tafs: tafs, planque: planque), "a list's hash")
        XCTAssertNil(Asks.act(ask(fresh, #"{"digest":"\#(d)","landed_sha256":"\#(list)"}"#), kiff: kiff, tafs: tafs, planque: planque),
                     "a new sign-in with a landed hash")
        XCTAssertNil(Asks.act(ask(url, #"{"digest":"\#(d)","landed_sha256":"\#(list)"}"#), kiff: kiff, tafs: tafs, planque: planque),
                     "an approve with a landed hash")
        XCTAssertNil(Asks.act(ask(landed, #"{"landed_sha256":"\#(list)","digest":"\#(d)"}"#), kiff: kiff, tafs: tafs, planque: planque),
                     "not in JCS bytes")
        XCTAssertTrue(AskAct.planqueLanded(tenant: "t1", grant: "g").onPlanque)
        XCTAssertFalse(AskAct.planqueLanded(tenant: "t1", grant: "g").onKIFF)
        let landedParts = try XCTUnwrap(Asks.landedParts(#"{"digest":"\#(d)","landed_sha256":"\#(list)"}"#))
        XCTAssertEqual(String(decoding: landedParts.approve, as: UTF8.self), #"{"digest":"\#(d)"}"#)
        XCTAssertEqual(landedParts.landed, list)
        // This phone says it draws the two planque asks it has a frame for, so KIFF serves them here, and no other kind.
        let says = Set((URLComponents(string: Asks.forMePath)?.queryItems ?? []).filter { $0.name == "says" }.compactMap(\.value))
        XCTAssertEqual(says, ["who_asks", "connect_fresh", "connect_landed"])
        // Not planque's host, or no planque named: never drawn.
        XCTAssertNil(Asks.act(ask(url, #"{"digest":"\#(d)"}"#), kiff: kiff, tafs: tafs))
        XCTAssertNil(Asks.act(ask("https://api.kiff.dev/v1/accounts/t1/grants/g/approve", #"{"digest":"\#(d)"}"#), kiff: kiff, tafs: tafs, planque: planque))
        // Bodies KIFF wouldn't take: none, empty object, upper-case or short hex, another field, a key twice, keys out of JCS
        // order, whitespace, an empty profile, KIFF's words or their language in an ask.
        for body in ["", "{}", #"{"digest":"\#(d.uppercased())"}"#, #"{"digest":"\#(d.dropLast())"}"#, #"{"digest":"\#(d)","text":"x"}"#,
                     #"{"digest":"\#(d)","digest":"\#(h)"}"#, #"{ "digest":"\#(d)"}"#,
                     #"{"kiff_profile":{"profile_sha256":"\#(h)"},"digest":"\#(d)"}"#,
                     #"{"digest":"\#(d)","kiff_profile":{}}"#,
                     #"{"digest":"\#(d)","kiff_profile":{"profile_sha256":"\#(h)","words_sha256":"\#(w)"}}"#,
                     #"{"digest":"\#(d)","kiff_profile":{"profile_sha256":"\#(h)","words_lang":"fr","words_sha256":"\#(w)"}}"#,
                     #"{"digest":"\#(d)","kiff_profile":{"profile_sha256":"\#(h.uppercased())"}}"#] {
            XCTAssertNil(Asks.act(ask(url, body), kiff: kiff, tafs: tafs, planque: planque), body)
        }
        // planque's other routes: never drawn.
        for path in ["grants/g/sites/approve", "grants/g/sign-in", "grants/g", "grants"] {
            XCTAssertNil(Asks.act(ask("https://planque.kiff.dev/v1/accounts/t1/\(path)", #"{"digest":"\#(d)"}"#), kiff: kiff, tafs: tafs, planque: planque), path)
        }
    }

    /// Coach's tools step, asked by a computer (the gateway's batch, KIFF's `BatchAskable`): drawn only on the gateway's host,
    /// only as the control server's tools. A draft's submit is never asked, on any host. As Android's AsksTest. Fails when the
    /// batch's check is dropped (plant: `batchAskable` always true).
    func testCoachsToolsStepIsDrawnOnlyAsTheControlServersToolsOnTheGateway() {
        let kiff = URL(string: "https://api.kiff.dev")!, tafs = URL(string: "https://cloud.tafs.kiff.dev")!
        let gateway = URL(string: "https://mcp.kiff.dev")!
        func ask(_ url: String, _ body: String) -> Ask {
            Ask(id: "a", method: "POST", url: url, body: body, bodySha256: SHA256.hash(data: Data(body.utf8)).map { String(format: "%02x", $0) }.joined())
        }
        let control = #"{"connections":[{"name":"kiff_control","control":true},{"name":"kiff_control_2","control":true}]}"#
        XCTAssertEqual(Asks.act(ask("https://mcp.kiff.dev/v1/connections/batch", control), kiff: kiff, tafs: tafs, gateway: gateway), .coachTools)
        XCTAssertTrue(AskAct.coachTools.onKIFF)
        let never: [(String, Ask)] = [
            ("a connection not the control server's", ask("https://mcp.kiff.dev/v1/connections/batch", #"{"connections":[{"name":"kiff_control","control":true},{"name":"stripe"}]}"#)),
            ("control false", ask("https://mcp.kiff.dev/v1/connections/batch", #"{"connections":[{"name":"x","control":false}]}"#)),
            ("control as a string", ask("https://mcp.kiff.dev/v1/connections/batch", #"{"connections":[{"name":"x","control":"true"}]}"#)),
            ("control as a number", ask("https://mcp.kiff.dev/v1/connections/batch", #"{"connections":[{"name":"x","control":1}]}"#)),
            ("no connections", ask("https://mcp.kiff.dev/v1/connections/batch", #"{"connections":[]}"#)),
            ("a key named twice", ask("https://mcp.kiff.dev/v1/connections/batch", #"{"connections":[{"name":"kiff_control","control":true,"control":true}]}"#)),
            ("a key named twice, escaped", ask("https://mcp.kiff.dev/v1/connections/batch", #"{"connections":[{"name":"a","control":true}],"conn\u0065ctions":[]}"#)),
            ("anything after the value", ask("https://mcp.kiff.dev/v1/connections/batch", control + " {}")),
            ("the batch on KIFF's host", ask("https://api.kiff.dev/v1/connections/batch", control)),
            ("the batch on tafs cloud's host", ask("https://cloud.tafs.kiff.dev/v1/connections/batch", control)),
            ("a draft's submit, on KIFF's host", ask("https://api.kiff.dev/v1/me/agent-drafts", #"{"agent_id":"setup-acme","cards":[]}"#)),
            ("a draft's submit, on the gateway's host", ask("https://mcp.kiff.dev/v1/me/agent-drafts", "{}")),
            ("one connection", ask("https://mcp.kiff.dev/v1/connections", #"{"name":"kiff_control","control":true}"#)),
            ("a version's switch, on the gateway's host", ask("https://mcp.kiff.dev/v1/tafs/t1/versions/2/switch", "{}")),
        ]
        for (why, a) in never { XCTAssertNil(Asks.act(a, kiff: kiff, tafs: tafs, gateway: gateway), why) }
        // A caller that names no gateway draws none of its acts.
        XCTAssertNil(Asks.act(ask("https://mcp.kiff.dev/v1/connections/batch", control), kiff: kiff, tafs: tafs))
    }

    /// The alert for a computer's ask goes when the ask ends: only that ask's, only on tafs cloud's `answered: true`.
    func testAnEndedAsksPushNamesTheAskWhoseAlertGoes() {
        XCTAssertEqual(PushDelegate.endedComputerAsk(["answered": true, "computer_ask": "ask_1"]), "ask_1")
        XCTAssertNil(PushDelegate.endedComputerAsk(["open": "needs-you", "change": "computer_ask", "computer_ask": "ask_1"]), "the alert itself")
        XCTAssertNil(PushDelegate.endedComputerAsk(["answered": true, "computer_ask": ""]), "no ask named")
        XCTAssertNil(PushDelegate.endedComputerAsk(["answered": true, "hold_id": "ce_1"]), "a held call's own clear")
        XCTAssertNil(PushDelegate.endedComputerAsk(["answered": false, "computer_ask": "ask_1"]), "not ended")
        XCTAssertNil(PushDelegate.endedComputerAsk(["change": "computer_ask", "ask_id": "ask_1"]), "the silent re-read push")
    }

    func testADeclineIsOneAsksOwnRoute() {
        XCTAssertEqual(Asks.declinePath("ask_1"), "/v1/me/asks/ask_1/decline")
        XCTAssertTrue(Asks.isDecline(Asks.declinePath("ask_1")))
        XCTAssertFalse(Asks.isDecline("/v1/me/asks//decline"), "no id: not one ask")
        XCTAssertFalse(Asks.isDecline("/v1/me/asks/decline"), "never the list")
        XCTAssertEqual(Asks.declinePath("a/b"), "/v1/me/asks/a%2Fb/decline", "an id is one segment")
    }

    func testABodyFieldAsksForNothingOnlyWhenAbsentNullOrFalse() {
        XCTAssertTrue(Asks.asksNothing(nil))
        XCTAssertTrue(Asks.asksNothing(NSNull()))
        XCTAssertTrue(Asks.asksNothing(false as NSNumber))
        XCTAssertFalse(Asks.asksNothing(true as NSNumber))
        XCTAssertFalse(Asks.asksNothing(0 as NSNumber), "a number isn't false")
        XCTAssertFalse(Asks.asksNothing("false"), "a string isn't false")
        XCTAssertEqual(Asks.bodyFields(Ask(id: "a", body: ""))?.count, 0, "an empty body asks for nothing")
        XCTAssertNil(Asks.bodyFields(Ask(id: "a", body: "[1]")), "a body that isn't an object has no fields")
    }

    /// A switch or going live is drawn only when every body field is one the phone knows, asking for nothing: a field tafs
    /// cloud adds later is never signed unseen, even as false.
    func testAVersionsBodyMayCarryOnlyItsKnownFieldsAskingForNothing() {
        func ask(_ body: String) -> Ask { Ask(id: "a", body: body) }
        XCTAssertTrue(Asks.asksOnlyTheAct(ask(""), known: ["check"]), "an empty body asks for nothing")
        XCTAssertTrue(Asks.asksOnlyTheAct(ask(#"{"stop_blocking":false,"redraft":null}"#), known: ["stop_blocking", "redraft"]))
        XCTAssertFalse(Asks.asksOnlyTheAct(ask(#"{"stop_blocking":true}"#), known: ["stop_blocking", "redraft"]), "asks for more")
        XCTAssertFalse(Asks.asksOnlyTheAct(ask(#"{"keep_cards":false}"#), known: ["stop_blocking", "redraft"]), "a key it doesn't know")
        XCTAssertFalse(Asks.asksOnlyTheAct(ask(#"{"check":false,"stop_blocking":false}"#), known: ["check"]), "a switch's key on live")
        XCTAssertFalse(Asks.asksOnlyTheAct(ask("[]"), known: ["check"]), "not an object")
    }

    /// The computer's name is the only text from it: drawn with no direction mark, and a control character as a space.
    func testTheComputersNameIsDrawnWithoutDirectionMarks() {
        XCTAssertEqual(Ask(id: "a", computer: "dev_1", computerName: "Studio\u{202E} Mac").from, "Studio Mac")
        XCTAssertEqual(Ask(id: "a", computer: "dev_1", computerName: "Studio\u{0007}Mac").from, "Studio Mac")
        XCTAssertEqual(Ask(id: "a", computer: "dev\u{200F}_1", computerName: "\u{202E}").from, "dev_1", "no name left: KIFF's id, cleaned too")
    }

    func testTheListIsReadOneAskAtATimeAndOnlyTheComputersNameIsDrawn() throws {
        let json = #"{"asks":[{"id":"a1","computer":"dev_1","computer_name":"Studio Mac","method":"POST"},{"status":"open"},{"id":"a2","computer":"dev_2","computer_name":7}]}"#
        let list = try JSONDecoder().decode(Ask.List.self, from: Data(json.utf8))
        XCTAssertEqual(list.asks.map(\.id), ["a1", "a2"], "an ask without an id is left out, never the list")
        XCTAssertEqual(list.asks.map(\.from), ["Studio Mac", "dev_2"], "no name: KIFF's id for the computer")
        XCTAssertEqual(try JSONDecoder().decode(Ask.List.self, from: Data(#"{"asks":"x"}"#.utf8)).asks, [])
    }
}

/// A computer's asks read by the app: each with its frame, or none (Decline only), and read again on a push.
@MainActor
final class AsksModelTests: XCTestCase {
    private func stubbedSession() -> URLSession {
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        return URLSession(configuration: config)
    }

    override func tearDown() {
        Keychain.delete(AppModel.tokenAccount)
        super.tearDown()
    }

    /// Over the brief nothing else reads the requests, and a silent push isn't promised: coming to the front reads them, so the
    /// one KIFF has stands first on the tab. Fails without the read in `cameToForeground`.
    func testComingToTheFrontReadsAComputersRequests() async throws {
        let model = await kiffModel()
        let empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        let one = Self.ask("a1", url: "https://api.test/v1/me/card-exceptions/ce_1/approve-once", body: "", sha: empty)
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, #"{"asks":[\#(one)]}"#)
        XCTAssertTrue(model.asks.isEmpty, "no push came")
        model.cameToForeground()
        for _ in 0..<100 where model.asks.isEmpty { try await Task.sleep(nanoseconds: 20_000_000) }
        XCTAssertEqual(model.asks.map(\.id), ["a1"], "read as the app came to the front")
    }

    private func kiffModel() async -> AppModel {
        let session = stubbedSession()
        let model = AppModel(signer: StubSigner(),
                             kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
                             cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session))
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([HomeJSON.rae]))
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[{"id":"depl_1","name":"Rae","job":"refunds","kiff_agent":"rae-k3f9","status":"active"}]}"#)
        await model.useSession("kiff_dev_x")
        return model
    }

    private static func ask(_ id: String, url: String, body: String, sha: String) -> String {
        let quoted = body.replacingOccurrences(of: "\"", with: "\\\"")
        return #"{"id":"\#(id)","status":"open","computer":"dev_mac","computer_name":"Studio Mac","method":"POST","url":"\#(url)","body":"\#(quoted)","body_sha256":"\#(sha)","expires_at":"2026-12-15T15:00:00Z"}"#
    }

    /// A computer's ask to approve a held call once is drawn from Needs you's own read of KIFF, by the hold's id; a hold this
    /// phone doesn't have gets no frame, so Decline only.
    func testApproveOnceIsDrawnFromThePhonesOwnHeldCallOrNotAtAll() async throws {
        let model = await kiffModel()
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[{"id":"ce_1","proposal_id":"p1","subject":"rae-k3f9","action":"refund_order","entity_id":"ord_4502","status":"held","reason_text":"Over the Card's limit for one call","breaches":[{"mandate_id":"m1","outcome":"per_action_exceeded","quantity":"sum(amount_cents)","limit":15000}],"parameters":{"amount_cents":48000},"created_at":"2099-10-14T10:41:00Z","expires_at":"2099-10-14T10:51:00Z","accounting_version":2}]}"#)
        await model.refresh()
        XCTAssertEqual(model.held.compactMap(\.kiffID), ["ce_1"], "the phone's own read")
        let empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        let mine = Self.ask("a1", url: "https://api.test/v1/me/card-exceptions/ce_1/approve-once", body: "", sha: empty)
        let other = Self.ask("a2", url: "https://api.test/v1/me/card-exceptions/ce_9/approve-once", body: "", sha: empty)
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, #"{"asks":[\#(mine),\#(other)]}"#)
        await model.loadAsks()
        XCTAssertEqual(model.askAct(model.asks[0]), .approveOnce(exception: "ce_1"))
        guard case .held(let call)? = model.askFrames["a1"] else { return XCTFail("drawn from the phone's own held call") }
        XCTAssertEqual(call.kiffID, "ce_1")
        XCTAssertNil(model.askFrames["a2"], "a hold the phone doesn't have: no frame, Decline only")
        XCTAssertEqual(ComputerAskCard.title(model: model)(.approveOnce(exception: "ce_1")), Words.NeedsYou.approveOnce)
    }

    /// The hold is read again just before Face ID: one gone from the phone's list since the frame was drawn reaches no prompt,
    /// and nothing is answered.
    func testApproveOnceRereadsTheHoldBeforeFaceID() async throws {
        let model = await kiffModel()
        let line = #"{"exceptions":[{"id":"ce_1","proposal_id":"p1","subject":"rae-k3f9","action":"refund_order","entity_id":"ord_4502","status":"held","reason_text":"Over the Card's limit for one call","breaches":[{"mandate_id":"m1","outcome":"per_action_exceeded","quantity":"sum(amount_cents)","limit":15000}],"parameters":{"amount_cents":48000},"created_at":"2099-10-14T10:41:00Z","expires_at":"2099-10-14T10:51:00Z","accounting_version":2}]}"#
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, line)
        await model.refresh()
        let empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        let mine = Self.ask("a1", url: "https://api.test/v1/me/card-exceptions/ce_1/approve-once", body: "", sha: empty)
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, #"{"asks":[\#(mine)]}"#)
        await model.loadAsks()
        guard case .held? = model.askFrames["a1"] else { return XCTFail("drawn") }
        // Answered elsewhere meanwhile: the phone's list no longer has it.
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        await model.refresh()
        StubProtocol.sent = []
        let approved = await model.approveAsk(model.asks[0], reason: "Approve")
        XCTAssertFalse(approved)
        XCTAssertEqual(model.askError, Words.Approval.askCantApproveHere)
        XCTAssertFalse(StubProtocol.sent.contains { $0.url?.path.hasSuffix("/approve-once") == true }, "nothing answered")
    }

    /// A hold still in the phone's list but past its end reaches no Face ID either: the re-read checks the clock too.
    func testApproveOnceRereadsAnExpiredHoldThatsStillListed() async throws {
        let model = await kiffModel()
        let soon = ISO8601DateFormatter().string(from: Date().addingTimeInterval(2))
        let line = #"{"exceptions":[{"id":"ce_1","proposal_id":"p1","subject":"rae-k3f9","action":"refund_order","entity_id":"ord_4502","status":"held","reason_text":"Over the Card's limit for one call","breaches":[{"mandate_id":"m1","outcome":"per_action_exceeded","quantity":"sum(amount_cents)","limit":15000}],"parameters":{"amount_cents":48000},"created_at":"2026-10-14T10:41:00Z","expires_at":"\#(soon)","accounting_version":2}]}"#
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, line)
        await model.refresh()
        let empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        let mine = Self.ask("a1", url: "https://api.test/v1/me/card-exceptions/ce_1/approve-once", body: "", sha: empty)
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, #"{"asks":[\#(mine)]}"#)
        await model.loadAsks()
        guard case .held? = model.askFrames["a1"] else { return XCTFail("drawn while it was open") }
        try await Task.sleep(nanoseconds: 3_000_000_000)
        XCTAssertTrue(model.held.contains { $0.kiffID == "ce_1" }, "still listed")
        StubProtocol.sent = []
        let approved = await model.approveAsk(model.asks[0], reason: "Approve")
        XCTAssertFalse(approved)
        XCTAssertEqual(model.askError, Words.Approval.askCantApproveHere)
        XCTAssertFalse(StubProtocol.sent.contains { $0.url?.path.hasSuffix("/approve-once") == true }, "nothing answered")
    }

    /// Each hold a computer's ask must never draw for Approve once: Decline only.
    func testApproveOnceNeverDrawsAHoldThePhoneDoesntApproveWhole() {
        let now = Date()
        func call(_ change: (inout HeldCall) -> Void = { _ in }) -> HeldCall {
            var c = HeldCall(tafID: UUID(), proposed: ProposedAction(action: "send_reply", summary: "Send a reply"), reason: "Asks each time",
                             heldAt: now, expiresAt: now.addingTimeInterval(600))
            c.kiffID = "ce_1"
            change(&c)
            return c
        }
        XCTAssertTrue(AppModel.askableHeld(call(), now: now), "a plain held reply")
        XCTAssertFalse(AppModel.askableHeld(call { $0.approvableOnce = false }, now: now), "over a total")
        XCTAssertFalse(AppModel.askableHeld(call { $0.purchaseUnreadable = true }, now: now), "a purchase that can't be read")
        XCTAssertFalse(AppModel.askableHeld(call { $0.needsRelease = true }, now: now), "a sign-in fill")
        XCTAssertFalse(AppModel.askableHeld(call { $0.heldInstall = true }, now: now), "a held install")
        XCTAssertFalse(AppModel.askableHeld(call { $0.partlyRead = true }, now: now), "read only in part")
        XCTAssertFalse(AppModel.askableHeld(call(), now: now.addingTimeInterval(601)), "past its end")
    }

    /// A purchase is never a computer's to ask, readable or not, each clause on its own: the purchase as read, its case
    /// alone, and one whose words don't read. The purchase is the contract's own (`contracts/purchase.json`, `approval`).
    func testApproveOnceNeverDrawsAPurchaseEachClauseOnItsOwn() throws {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("contracts/purchase.json")
        let contract = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
        let value = try XCTUnwrap((contract["approval"] as? [String: Any])?["value"] as? [String: Any])
        let one: [String: Any] = ["id": "exc_7f3a", "proposal_id": "tc_1", "subject": "agent_shop", "action": "buy", "entity_id": "",
                                  "status": "held", "breaches": [], "created_at": "2026-11-28T09:14:00Z", "accounting_version": 1,
                                  "purchase": value]
        let exception = try KIFFClient.decoder.decode(KIFFClient.CardException.self, from: JSONSerialization.data(withJSONObject: one))
        let now = Date()
        var read = KIFFMapping.held(exception, tafID: UUID())
        read.expiresAt = now.addingTimeInterval(600)
        // Everything but the purchase as askable, so each refusal below is the purchase's.
        read.approvableOnce = true
        read.needsRelease = nil
        read.heldInstall = nil
        read.partlyRead = nil
        read.purchaseUnreadable = nil
        XCTAssertNotNil(read.purchase, "the contract's purchase reads")
        XCTAssertNotNil(read.purchaseBinding, "and its case")

        var whole = read
        XCTAssertFalse(AppModel.askableHeld(whole, now: now), "the purchase as read")
        whole.purchaseBinding = nil
        XCTAssertFalse(AppModel.askableHeld(whole, now: now), "the purchase alone")
        var caseOnly = read
        caseOnly.purchase = nil
        XCTAssertFalse(AppModel.askableHeld(caseOnly, now: now), "its case alone")
        var plain = read
        plain.purchase = nil
        plain.purchaseBinding = nil
        XCTAssertTrue(AppModel.askableHeld(plain, now: now), "the same hold with no purchase: askable, so each refusal above is the purchase's")
    }

    func testAReadOfTheAsksThatFailsIsSaidAndOneThatAnswersClearsIt() async throws {
        let model = await kiffModel()
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (503, #"{"error":"unavailable"}"#)
        await model.loadAsks()
        XCTAssertTrue(model.asksUnread, "a read that fails is said on Needs you, with Try again")
        XCTAssertTrue(model.asks.isEmpty, "and no list is drawn as if it were read")
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, #"{"asks":[]}"#)
        await model.loadAsks()
        XCTAssertFalse(model.asksUnread, "a read that answers clears it")
    }

    /// A computer this phone never let in: KIFF's `unpaired.since` is read, an `unpaired` with no readable time is still one,
    /// and none, or null, is a computer this phone paired. The phone says so on its reads (`says=who_asks`) now that it draws it.
    func testAnUnpairedComputersAskIsReadAndThePhoneSaysWhoAsks() throws {
        func one(_ extra: String) throws -> Ask {
            try KIFFClient.decoder.decode(Ask.self, from: Data((#"{"id":"a1","computer":"dev_mac""# + extra + "}").utf8))
        }
        let unpaired = try one(#","unpaired":{"since":"2026-12-29T09:59:48Z"}"#)
        XCTAssertTrue(unpaired.unpaired)
        XCTAssertNotNil(unpaired.signedInSince, "since when, in the account's zone")
        let noTime = try one(#","unpaired":{"since":7}"#)
        XCTAssertTrue(noTime.unpaired, "a time that doesn't read: still unpaired, never a paired computer")
        XCTAssertNil(noTime.signedInSince)
        XCTAssertTrue(try one(#","unpaired":{}"#).unpaired)
        XCTAssertFalse(try one("").unpaired, "none: a computer this phone paired")
        XCTAssertFalse(try one(#","unpaired":null"#).unpaired)
        XCTAssertEqual(Asks.forMePath, "/v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed")
    }

    /// "This wasn't me" is the ask's own decline with `not_me`, signed as a decline is, and says what KIFF answered: signed out,
    /// or still signed in with the way to Devices. A paired computer's ask has no such answer.
    func testThisWasntMeDeclinesWithNotMeAndSaysWhatCameOfIt() async throws {
        let model = await kiffModel()
        model.kiffTenant = "t1"
        model.sessionHasKey = true
        let empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        let base = Self.ask("a1", url: "https://api.test/v1/me/card-exceptions/ce_1/approve-once", body: "", sha: empty)
        let unpaired = String(base.dropLast()) + #","unpaired":{"since":"2026-12-29T09:59:48Z"}}"#
        for (signedOut, words) in [(true, Words.Approval.Unpaired.declined), (false, Words.Approval.Unpaired.declinedStillSignedIn)] {
            StubProtocol.sent = []
            StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, #"{"asks":[\#(unpaired)]}"#)
            await model.loadAsks()
            StubProtocol.responses["POST /v1/me/asks/a1/decline"] = (200, #"{"id":"a1","status":"declined","signed_out":\#(signedOut)}"#)
            StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, #"{"asks":[]}"#)
            let done = await model.declineAskNotMe(model.asks[0], reason: "Decline")
            XCTAssertTrue(done)
            let sent = try XCTUnwrap(StubProtocol.sent.first { $0.httpMethod == "POST" && $0.url?.path == "/v1/me/asks/a1/decline" })
            var data = sent.httpBody
            if data == nil, let stream = sent.httpBodyStream {
                stream.open(); defer { stream.close() }
                var read = Data(); var buffer = [UInt8](repeating: 0, count: 1024)
                while stream.hasBytesAvailable { let n = stream.read(&buffer, maxLength: buffer.count); if n <= 0 { break }; read.append(buffer, count: n) }
                data = read
            }
            let body = try XCTUnwrap(try JSONSerialization.jsonObject(with: XCTUnwrap(data)) as? [String: String])
            XCTAssertEqual(body, ["reason": "not_me"])
            XCTAssertEqual(model.notMeOutcome, words)
            XCTAssertTrue(model.asks.isEmpty, "the ask leaves the list")
        }
        // A computer this phone paired: no "This wasn't me", nothing sent.
        StubProtocol.sent = []
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, #"{"asks":[\#(base)]}"#)
        await model.loadAsks()
        let refused = await model.declineAskNotMe(model.asks[0], reason: "Decline")
        XCTAssertFalse(refused)
        XCTAssertFalse(StubProtocol.sent.contains { $0.url?.path == "/v1/me/asks/a1/decline" })
    }

    /// Signed out while "This wasn't me" was on its way: what came of it is the last account's, and the next one never shows it.
    func testThisWasntMeAnsweredAfterASignOutSaysNothingOnTheNextAccount() async throws {
        let model = await kiffModel()
        model.kiffTenant = "t1"
        model.sessionHasKey = true
        let empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        let base = Self.ask("a1", url: "https://api.test/v1/me/card-exceptions/ce_1/approve-once", body: "", sha: empty)
        let unpaired = String(base.dropLast()) + #","unpaired":{"since":"2026-12-29T09:59:48Z"}}"#
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, #"{"asks":[\#(unpaired)]}"#)
        await model.loadAsks()
        StubProtocol.responses["POST /v1/me/asks/a1/decline"] = (200, #"{"id":"a1","status":"declined","signed_out":true}"#)
        StubProtocol.holdOnce = "POST /v1/me/asks/a1/decline"
        let ask = model.asks[0]
        let declining = Task { await model.declineAskNotMe(ask, reason: "Decline") }
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
            DispatchQueue.global().async { StubProtocol.arrived.wait(); done.resume() }
        }
        model.forgetSession()
        StubProtocol.release.signal()
        let done = await declining.value
        XCTAssertFalse(done)
        XCTAssertNil(model.notMeOutcome, "never the last account's line on the next")
        XCTAssertNil(model.askError)
    }

    /// A decline KIFF refuses, the ask having changed or ended meanwhile, is said, and the asks are read again: a row that's
    /// gone isn't left standing with nothing to answer.
    func testARefusedDeclineReadsTheAsksAgain() async throws {
        let model = await kiffModel()
        // A session with this phone's key and its account, as a decline needs (`declineAsk`'s first guard).
        model.kiffTenant = "t1"
        model.sessionHasKey = true
        let empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        let mine = Self.ask("a1", url: "https://api.test/v1/me/card-exceptions/ce_1/approve-once", body: "", sha: empty)
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, #"{"asks":[\#(mine)]}"#)
        await model.loadAsks()
        XCTAssertEqual(model.asks.map(\.id), ["a1"])
        StubProtocol.responses["POST /v1/me/asks/a1/decline"] = (409, #"{"error":"stale"}"#)
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, #"{"asks":[]}"#)
        let declined = await model.declineAsk(model.asks[0], reason: "Decline")
        XCTAssertFalse(declined)
        XCTAssertTrue(StubProtocol.sent.contains { $0.url?.path == "/v1/me/asks/a1/decline" }, "the decline was sent")
        XCTAssertNotNil(model.askError, "the refusal is said")
        XCTAssertTrue(model.asks.isEmpty, "and the asks are read again: the one that changed meanwhile is gone")
    }

    /// A computer's request for a new taf is headed by KIFF's own title of the draft, with the taf's name, though this phone
    /// doesn't know the taf yet; and one that connects an app has no Approve without KIFF's lines, which name the app first.
    func testARequestForANewTafIsHeadedByKIFFsTitleAndOneThatConnectsAnAppNeedsItsLines() async throws {
        let model = await kiffModel()
        func draft(_ extra: String) throws -> KIFFClient.AgentDraft {
            let json = #"{"id":"d_1","agent_id":"morning-charges","status":"draft","version":"3""# + extra + "}"
            return try KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: Data(json.utf8))
        }
        let line = #","category_lines":[{"group":"goes_ahead","category":"connection","words":"Connects Demo shop, to use: List the shop's charges"}]"#
        let connects = #","connections":[{"toolkit":"demo-shop"}]"#
        let titled = #","card_title":"Morning charges total's Card""#
        XCTAssertNil(model.askTafName("morning-charges"), "a taf nobody has approved yet: not in this phone's list")
        XCTAssertEqual(ComputerAskCard.heading(.draft(try draft(titled + connects + line)), act: .newCard, model: model),
                       "Morning charges total's Card", "KIFF's own title, with the taf's name")
        XCTAssertNil(ComputerAskCard.heading(.draft(try draft(titled + connects)), act: .newCard, model: model),
                     "it connects an app and KIFF's lines aren't there: no Approve")
        XCTAssertNil(ComputerAskCard.heading(.draft(try draft(titled + #","connections":[{"toolkit":"demo-shop"},{"toolkit":"mail"}]"# + line)),
                                             act: .newCard, model: model), "two connections, one named: no Approve")
        let other = #","category_lines":[{"group":"goes_ahead","category":"read","words":"Read the shop's charges"}]"#
        XCTAssertNil(ComputerAskCard.heading(.draft(try draft(titled + connects + other)), act: .newCard, model: model),
                     "KIFF's lines without a connection line: no Approve")
        XCTAssertNil(ComputerAskCard.heading(.draft(try draft(#","cards":[]"# + connects)), act: .newCard, model: model),
                     "a no-app draft that names a connection without its line: no Approve either")
        XCTAssertEqual(ComputerAskCard.heading(.draft(try draft(titled + #","cards":[]"#)), act: .newCard, model: model),
                       Words.Approval.NoApp.title, "a no-app draft that connects nothing keeps its own title")
        XCTAssertNil(ComputerAskCard.heading(.draft(try draft(#","cards":[]"#)), act: .newCard, model: model),
                     "one that names no taf at all: no Approve, no-app or not")
        XCTAssertEqual(ComputerAskCard.heading(.draft(try draft(titled)), act: .newCard, model: model),
                       "Morning charges total's Card", "it connects nothing: its title, with the Cards' own lines")
        // A title that draws nothing is none, and with no label and no job the card reads "The taf's Card": it names no taf, so
        // no Approve (the rule on every phone, the last screen before Face ID). Named by its label, it's headed by it.
        let nameless = try draft(#","card_title":"\u200B""# + line)
        XCTAssertEqual(nameless.shownTitle, Words.Card.theTafsCard, "drawn as it reads today")
        XCTAssertTrue(nameless.namesNoTaf)
        XCTAssertNil(ComputerAskCard.heading(.draft(nameless), act: .newCard, model: model), "\"The taf's Card\": no Approve")
        XCTAssertEqual(ComputerAskCard.heading(.draft(try draft(#","card_title":"\u200B","label":"Morning charges""# + line)), act: .newCard, model: model),
                       Words.Coach.cardOf(owner: "Morning charges"), "named by its label: headed by it")
    }

    func testANoAppDraftIsDrawnOnlyWithItsCardsReadAndNoneStillADraft() async throws {
        // The shared table's N1 and N2 (vectors/cards-for-the-phone.json): a taf with no app is approved on the phone as its own
        // Coach approves it, its Cards read and none; unread, or signed already, it gets no frame and Decline only.
        let confirm = Self.ask("a1", url: "https://api.test/v1/me/agent-drafts/d_1/confirm", body: #"{"version":"3"}"#,
                               sha: "7222843dc1c40134b70d43ce41cdc9828094b722b762389cc7f9d3efafa20652")
        for (draft, drawn, why) in [
            (#"{"id":"d_1","agent_id":"mail-digest","status":"draft","version":"3","cards":[]}"#, true, "its Cards read and none, still a draft"),
            (#"{"id":"d_1","agent_id":"mail-digest","status":"draft","version":"3"}"#, false, "its Cards unread"),
            (#"{"id":"d_1","agent_id":"mail-digest","status":"draft","version":"3","cards":null}"#, false, "its Cards null"),
            (#"{"id":"d_1","agent_id":"mail-digest","status":"confirmed","version":"3","cards":[]}"#, false, "signed already"),
            (#"{"id":"d_1","agent_id":"mail-digest","status":"draft","version":"4","cards":[]}"#, false, "at another version"),
        ] {
            let model = await kiffModel()
            StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, #"{"asks":[\#(confirm)]}"#)
            StubProtocol.responses["GET /v1/me/agent-drafts/d_1"] = (200, draft)
            await model.loadAsks()
            XCTAssertEqual(model.asks.map(\.id), ["a1"], why)
            if drawn {
                guard case .draft(let read)? = model.askFrames["a1"] else { return XCTFail("drawn: \(why)") }
                XCTAssertEqual(read.cards?.isEmpty, true, why)
            } else {
                XCTAssertNil(model.askFrames["a1"], "no frame: \(why)")
            }
        }
    }

    /// A computer's ask for a version whose Card tafs cloud can take with it (`ready` says `together`) is drawn with that very
    /// draft, at its version, and answered under one Face ID by one signature over both: the switch as asked, naming KIFF's
    /// confirm of the drawn draft at the drawn version (`with`), and that confirm's half beside it, naming the switch. A draft
    /// that moved past the version `ready` named isn't drawn that way, and the ask is answered as before, alone. Fails without
    /// the pair in `approveAsk` (no `KIFF-Confirm-Signature`), or with the version check in `askVersionTogether` dropped.
    func testAComputersVersionAskTakesItsCardInOneSignatureOverTheDraftItDrew() async throws {
        let signer = RecordingSigner()
        let session = stubbedSession()
        let model = AppModel(signer: signer, kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
                             cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session))
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([HomeJSON.rae]))
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[{"id":"depl_1","name":"Rae","job":"refunds","kiff_agent":"rae-k3f9","status":"active"}]}"#)
        // Ready whatever runs the tests: a Mac with no Touch ID isn't, and the signer here records.
        model.readApprovalReadiness = { .ready }; model.checkApprovalReadiness()
        await model.useSession("kiff_dev_x", tenant: "t_01")
        let tenant = try XCTUnwrap(model.kiffTenant)
        let switchAsk = Self.ask("a1", url: "https://cloud.test/v1/tafs/depl_1/versions/2/switch", body: "{}",
                                 sha: "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a")
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, #"{"asks":[\#(switchAsk)]}"#)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, #"{"versions":[{"n":1,"by":"setup","created":"2026-10-19T09:00:00Z","digest":"d1","live":true},{"n":2,"note":"Refunds up to 30","by":"setup","created":"2026-10-20T09:00:00Z","digest":"d2","live":false,"draft":"d_2"}]}"#)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/ready"] = (200, #"{"together":true,"draft":"d_2","version":"5"}"#)
        let draftJSON = #"{"id":"d_2","agent_id":"rae-k3f9","status":"draft","version":"5","cards":[{"id":"c1","grants":[{"action":"refund","tool_class":"irreversible","gate":"asks","kind_choices":["irreversible","delete"]}],"aggregates":[],"lines":["Refund an order: asks you first"]}]}"#
        StubProtocol.responses["GET /v1/me/agent-drafts/d_2"] = (200, draftJSON)
        await model.loadAsks()
        guard case .version(_, let drawn?)? = model.askFrames["a1"] else { return XCTFail("drawn with the draft ready says") }
        XCTAssertEqual(drawn.version, "5")
        XCTAssertEqual(model.askTogether["a1"], TafsCloud.VersionReady(together: true, draft: "d_2", version: "5"))

        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/switch"] = (200, #"{"switching":{"n":2,"at":"2026-10-20T08:00:00Z"}}"#)
        StubProtocol.sent = []
        let approved = await model.approveAsk(model.asks[0], reason: "Approve")
        XCTAssertTrue(approved, model.askError ?? "")
        let sw = try XCTUnwrap(StubProtocol.sent.first { $0.url?.path == "/v1/tafs/depl_1/versions/2/switch" })
        XCTAssertEqual(sw.value(forHTTPHeaderField: Asks.header), "a1")
        let own = try XCTUnwrap(sw.value(forHTTPHeaderField: "KIFF-Device-Signature"))
        let theirs = try XCTUnwrap(sw.value(forHTTPHeaderField: "KIFF-Confirm-Signature"), "KIFF's half goes beside the switch")
        let at = try XCTUnwrap(own.split(separator: ",").first.map { String($0.dropFirst(2)) })
        let switchHash = RequestsTogether.hash(KIFFClient.requestMessage(tenant: tenant, method: "POST", uri: "/v1/tafs/depl_1/versions/2/switch",
                                                                         body: Data("{}".utf8), signedAt: at))
        let confirmHash = RequestsTogether.hash(KIFFClient.requestMessage(tenant: tenant, method: "POST", uri: "/v1/me/agent-drafts/d_2/confirm",
                                                                          body: Data(#"{"version":"5","after_with":true}"#.utf8), signedAt: at))
        XCTAssertEqual(own, "t=\(at),v3=signature,with=sha256:\(confirmHash)", "the switch names the confirm of the draft drawn")
        XCTAssertEqual(theirs, "t=\(at),v3=signature,with=sha256:\(switchHash)", "the confirm names the switch")
        XCTAssertEqual(signer.signed.last, String(decoding: RequestsTogether.message(tenant: tenant, signedAt: at, switchHash, confirmHash), as: UTF8.self),
                       "one signature over both")
        XCTAssertFalse(StubProtocol.sent.contains { $0.url?.path == "/v1/me/agent-drafts/d_2/confirm" }, "tafs cloud sends the confirm")

        // The draft moved past the version ready named: not drawn as a pair, and answered alone, with none of its Card's lines.
        StubProtocol.responses["GET /v1/me/agent-drafts/d_2"] = (200, draftJSON.replacingOccurrences(of: #""version":"5""#, with: #""version":"6""#))
        await model.loadAsks()
        XCTAssertNil(model.askTogether["a1"])
        XCTAssertEqual(model.askFrames["a1"], .versionCardNext(note: "Refunds up to 30"), "the note, and its Card next")
        // ready says the Card takes its own yes: the same.
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/ready"] = (200, #"{"together":false,"draft":"d_2","version":"5"}"#)
        await model.loadAsks()
        XCTAssertEqual(model.askFrames["a1"], .versionCardNext(note: "Refunds up to 30"))
        StubProtocol.sent = []
        _ = await model.approveAsk(model.asks[0], reason: "Approve")
        let alone = try XCTUnwrap(StubProtocol.sent.first { $0.url?.path == "/v1/tafs/depl_1/versions/2/switch" })
        XCTAssertNil(alone.value(forHTTPHeaderField: "KIFF-Confirm-Signature"))
    }

    /// A version's note above a computer's ask is drawn as KIFF's lines are: the marks that hide or turn text taken out, its
    /// line breaks kept, and one that shows nothing is no note (`askNote`), as Android's.
    func testAVersionsNoteIsDrawnAsKIFFsLinesAndMarksAloneAreNoNote() {
        XCTAssertNil(AppModel.askNote(nil))
        XCTAssertNil(AppModel.askNote(""))
        XCTAssertNil(AppModel.askNote(" \n\t "))
        XCTAssertNil(AppModel.askNote("\u{200B}\u{202E}\u{2066}"), "marks alone are no note")
        XCTAssertEqual(AppModel.askNote("Refunds\u{202E} up to 30"), "Refunds up to 30", "a direction mark taken out")
        XCTAssertEqual(AppModel.askNote("Line one\r\nLine two"), "Line one\nLine two", "its line breaks kept")
    }

    /// The taf's own version screens draw a version's note through the same helper as a computer's ask: its list, its page and a
    /// try's, so one note never reads two ways.
    func testATafsVersionScreensDrawItsNoteThroughTheOneHelper() throws {
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let detail = try String(contentsOf: views.appendingPathComponent("TafDetailView.swift"), encoding: .utf8)
        let trial = try String(contentsOf: views.appendingPathComponent("TrialViews.swift"), encoding: .utf8)
        XCTAssertTrue(detail.contains("            if let note = AppModel.askNote(v.note) {"), "the versions list")
        XCTAssertTrue(detail.contains("Text(AppModel.askNote(version.note).map { Words.Version.numberNote("), "a version's page")
        XCTAssertTrue(trial.contains("Text(AppModel.askNote(version.note).map { Words.Version.tryNumberNote("), "a try's page")
        for source in [detail, trial] { XCTAssertFalse(source.contains("version.note.map") || source.contains("let note = v.note"), "no note drawn raw") }
    }

    /// A version whose note is marks alone, asked by a computer: no note stands above the Cards that stay, and nothing draws
    /// as an empty line above Approve.
    func testAVersionAskWhoseNoteIsMarksAloneDrawsNoNote() async throws {
        let signer = RecordingSigner()
        let session = stubbedSession()
        let model = AppModel(signer: signer, kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
                             cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session))
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([HomeJSON.rae]))
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[{"id":"depl_1","name":"Rae","job":"refunds","kiff_agent":"rae-k3f9","status":"active"}]}"#)
        model.readApprovalReadiness = { .ready }; model.checkApprovalReadiness()
        await model.useSession("kiff_dev_x", tenant: "t_01")
        let switchAsk = Self.ask("a1", url: "https://cloud.test/v1/tafs/depl_1/versions/2/switch", body: "{}",
                                 sha: "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a")
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, #"{"asks":[\#(switchAsk)]}"#)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, #"{"versions":[{"n":1,"by":"setup","created":"2026-10-19T09:00:00Z","digest":"d1","live":true},{"n":2,"note":"\u200b\u202e","by":"setup","created":"2026-10-20T09:00:00Z","digest":"d2","live":false,"draft":"d_2"}]}"#)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/ready"] = (200, #"{"together":false}"#)
        StubProtocol.responses["GET /v1/me/mandates"] = (200, #"{"mandates":[{"id":"c1","subject":"rae-k3f9","active":true,"lines":["Refund up to €30: goes ahead"]}]}"#)
        await model.loadAsks()
        XCTAssertEqual(model.askFrames["a1"], .versionKept(note: nil, kept: [["Refund up to €30: goes ahead"]]))
    }

    /// A version whose yes signs no draft (`ready` names none): the Cards that stay are every one KIFF holds for the taf's agent,
    /// in KIFF's own lines, and Approve sends the switch. One of them with no lines, or none read, is no frame. A 409 with words
    /// is tafs cloud saying it can't be made ready: those words, Decline alone, and nothing sent. Anything else is no frame.
    func testAVersionAskAsksReadyFirstAndDrawsWhatStaysOrWhyNot() async throws {
        let signer = RecordingSigner()
        let session = stubbedSession()
        let model = AppModel(signer: signer, kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
                             cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session))
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([HomeJSON.rae]))
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[{"id":"depl_1","name":"Rae","job":"refunds","kiff_agent":"rae-k3f9","status":"active"}]}"#)
        // Ready whatever runs the tests: a Mac with no Touch ID isn't, and the signer here records.
        model.readApprovalReadiness = { .ready }; model.checkApprovalReadiness()
        await model.useSession("kiff_dev_x", tenant: "t_01")
        let tenant = try XCTUnwrap(model.kiffTenant)
        let switchAsk = Self.ask("a1", url: "https://cloud.test/v1/tafs/depl_1/versions/2/switch", body: "{}",
                                 sha: "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a")
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, #"{"asks":[\#(switchAsk)]}"#)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, #"{"versions":[{"n":1,"by":"setup","created":"2026-10-19T09:00:00Z","digest":"d1","live":true},{"n":2,"note":"Refunds up to 30","by":"setup","created":"2026-10-20T09:00:00Z","digest":"d2","live":false,"draft":"d_2"}]}"#)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/ready"] = (200, #"{"together":false}"#)
        StubProtocol.responses["GET /v1/me/mandates"] = (200, #"{"mandates":[{"id":"c1","subject":"rae-k3f9","active":true,"lines":["Refund up to €30: goes ahead"]},{"id":"c7","subjects":["rae-k3f9","other"],"active":true,"lines":["Read charges: goes ahead"]},{"id":"c9","subject":"other","active":true,"lines":["Not this taf's"]},{"id":"c4","subject":"rae-k3f9","active":false,"lines":["Revoked"],"revoked_at":"2026-10-01T00:00:00Z"},{"id":"c5","subject":"rae-k3f9","active":false,"lines":["Ended by its date"],"valid_until":"2026-10-15T00:00:00Z"}]}"#)
        await model.loadAsks()
        XCTAssertEqual(model.askFrames["a1"], .versionKept(note: "Refunds up to 30", kept: [["Refund up to €30: goes ahead"], ["Read charges: goes ahead"]]),
                       "every Card KIFF says is in force for the agent, a shared one too; another agent's, a revoked one and one past its end left out")
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/switch"] = (200, #"{"switching":{"n":2,"at":"2026-10-20T08:00:00Z"}}"#)
        StubProtocol.sent = []
        let approved = await model.approveAsk(model.asks[0], reason: "Approve")
        XCTAssertTrue(approved, model.askError ?? "")
        XCTAssertNil(try XCTUnwrap(StubProtocol.sent.first { $0.url?.path == "/v1/tafs/depl_1/versions/2/switch" }).value(forHTTPHeaderField: "KIFF-Confirm-Signature"))
        // One Card KIFF gives no lines for: nothing stands in for it, so no frame.
        StubProtocol.responses["GET /v1/me/mandates"] = (200, #"{"mandates":[{"id":"c1","subject":"rae-k3f9","active":true,"lines":["Refund up to €30: goes ahead"]},{"id":"c7","subject":"rae-k3f9","active":true,"lines":[]}]}"#)
        await model.loadAsks()
        XCTAssertNil(model.askFrames["a1"])
        // One of the agent's Cards that doesn't say whether it's in force: KIFF's word is missing, so no frame.
        StubProtocol.responses["GET /v1/me/mandates"] = (200, #"{"mandates":[{"id":"c1","subject":"rae-k3f9","active":true,"lines":["Refund up to €30: goes ahead"]},{"id":"c8","subject":"rae-k3f9","lines":["Says nothing of being in force"]}]}"#)
        await model.loadAsks()
        XCTAssertNil(model.askFrames["a1"])
        // KIFF's list unread: no frame.
        StubProtocol.responses["GET /v1/me/mandates"] = (500, #"{"error":"down"}"#)
        await model.loadAsks()
        XCTAssertNil(model.askFrames["a1"])
        // tafs cloud can't make it ready: its words, no heading, and Approve sends nothing.
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/ready"] = (409, #"{"error":"version_declined","words":"You said no to this one, so it can't be approved any more."}"#)
        await model.loadAsks()
        let refused = try XCTUnwrap(model.askFrames["a1"])
        XCTAssertEqual(refused, .versionRefused(note: "Refunds up to 30", words: "You said no to this one, so it can't be approved any more."))
        XCTAssertNil(ComputerAskCard.heading(refused, act: model.askAct(model.asks[0]), model: model), "Decline alone")
        StubProtocol.sent = []
        let refusedYes = await model.approveAsk(model.asks[0], reason: "Approve")
        XCTAssertFalse(refusedYes)
        XCTAssertFalse(StubProtocol.sent.contains { $0.url?.path == "/v1/tafs/depl_1/versions/2/switch" }, "nothing sent")
        // A 409 with no words, or any other failure: no frame, asked again at the next read.
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/ready"] = (409, #"{"error":"that version is live already"}"#)
        await model.loadAsks()
        XCTAssertNil(model.askFrames["a1"])
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/ready"] = (500, #"{"error":"down","words":"Something went wrong."}"#)
        await model.loadAsks()
        XCTAssertNil(model.askFrames["a1"])
    }

    /// The yes signs what was drawn when Approve was pressed, whatever a read of the asks draws while Face ID is up (coming back to
    /// the app, another ask arriving). Drawn as a pair at version 5 and read again at 6 during the prompt: the pair names 5, and
    /// tafs cloud refuses it by name if the draft moved. Drawn alone ("comes next") and read again as a pair: it goes alone, with
    /// no confirm signed beside it. Fails with the frame and the pair read after Face ID.
    func testTheYesSignsWhatWasDrawnWhenItWasPressed() async throws {
        let signer = PromptSigner()
        let session = stubbedSession()
        let model = AppModel(signer: signer, kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
                             cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session))
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([HomeJSON.rae]))
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[{"id":"depl_1","name":"Rae","job":"refunds","kiff_agent":"rae-k3f9","status":"active"}]}"#)
        model.readApprovalReadiness = { .ready }; model.checkApprovalReadiness()
        await model.useSession("kiff_dev_x", tenant: "t_01")
        let tenant = try XCTUnwrap(model.kiffTenant)
        let switchAsk = Self.ask("a1", url: "https://cloud.test/v1/tafs/depl_1/versions/2/switch", body: "{}",
                                 sha: "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a")
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, #"{"asks":[\#(switchAsk)]}"#)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, #"{"versions":[{"n":1,"by":"setup","created":"2026-10-19T09:00:00Z","digest":"d1","live":true},{"n":2,"note":"Refunds up to 30","by":"setup","created":"2026-10-20T09:00:00Z","digest":"d2","live":false,"draft":"d_2"}]}"#)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/switch"] = (200, #"{"switching":{"n":2,"at":"2026-10-20T08:00:00Z"}}"#)
        let draftJSON = #"{"id":"d_2","agent_id":"rae-k3f9","status":"draft","version":"5","cards":[{"id":"c1","grants":[{"action":"refund","tool_class":"irreversible","gate":"asks","kind_choices":["irreversible","delete"]}],"aggregates":[],"lines":["Refund an order: asks you first"]}]}"#
        let atSix = draftJSON.replacingOccurrences(of: #""version":"5""#, with: #""version":"6""#)

        // Drawn as a pair at 5; during the prompt the draft is at 6, which ready's 5 no longer matches.
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/ready"] = (200, #"{"together":true,"draft":"d_2","version":"5"}"#)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_2"] = (200, draftJSON)
        await model.loadAsks()
        XCTAssertNotNil(model.askTogether["a1"])
        signer.during = {
            StubProtocol.responses["GET /v1/me/agent-drafts/d_2"] = (200, atSix)
            await model.loadAsks()
            XCTAssertNil(model.askTogether["a1"], "the read during the prompt draws it alone")
        }
        StubProtocol.sent = []
        _ = await model.approveAsk(model.asks[0], reason: "Approve")
        let sw = try XCTUnwrap(StubProtocol.sent.first { $0.url?.path == "/v1/tafs/depl_1/versions/2/switch" })
        let own = try XCTUnwrap(sw.value(forHTTPHeaderField: "KIFF-Device-Signature"))
        let at = try XCTUnwrap(own.split(separator: ",").first.map { String($0.dropFirst(2)) })
        let atFive = RequestsTogether.hash(KIFFClient.requestMessage(tenant: tenant, method: "POST", uri: "/v1/me/agent-drafts/d_2/confirm",
                                                                     body: Data(#"{"version":"5","after_with":true}"#.utf8), signedAt: at))
        XCTAssertEqual(own, "t=\(at),v3=signature,with=sha256:\(atFive)", "the pair names the version that was drawn, 5")
        XCTAssertNotNil(sw.value(forHTTPHeaderField: "KIFF-Confirm-Signature"))

        // Drawn alone, as "comes next"; during the prompt ready says together: it goes alone.
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/ready"] = (200, #"{"together":false,"draft":"d_2","version":"5"}"#)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_2"] = (200, draftJSON)
        await model.loadAsks()
        XCTAssertEqual(model.askFrames["a1"], .versionCardNext(note: "Refunds up to 30"))
        signer.during = {
            StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/ready"] = (200, #"{"together":true,"draft":"d_2","version":"5"}"#)
            await model.loadAsks()
            XCTAssertNotNil(model.askTogether["a1"], "the read during the prompt draws it as a pair")
        }
        StubProtocol.sent = []
        _ = await model.approveAsk(model.asks[0], reason: "Approve")
        let alone = try XCTUnwrap(StubProtocol.sent.first { $0.url?.path == "/v1/tafs/depl_1/versions/2/switch" })
        XCTAssertNil(alone.value(forHTTPHeaderField: "KIFF-Confirm-Signature"), "no Card signed that wasn't drawn")
    }

    func testEachAskIsReadWithItsFrameOrNoneAndAPushReadsThemAgain() async throws {
        let model = await kiffModel()
        let confirm = Self.ask("a1", url: "https://api.test/v1/me/agent-drafts/d_1/confirm", body: #"{"version":"3"}"#,
                               sha: "7222843dc1c40134b70d43ce41cdc9828094b722b762389cc7f9d3efafa20652")
        let trial = Self.ask("a2", url: "https://api.test/v1/me/agent-drafts/d_1/confirm", body: #"{"version":"3","as":"trial"}"#,
                             sha: "6fcd6dde227af6f96d3f9ce17a5e6d4242533f79cacf9945fe33d0a37799fa1f")
        let card = Self.ask("a3", url: "https://api.test/v1/me/mandates", body: "{}",
                            sha: "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a")
        let elsewhere = Self.ask("a4", url: "https://evil.test/v1/me/mandates", body: "{}",
                                 sha: "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a")
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, #"{"asks":[\#(confirm),\#(trial),\#(card),\#(elsewhere)]}"#)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_1"] = (200, #"{"id":"d_1","agent_id":"rae-k3f9","status":"pending","version":"3","cards":[{"id":"c1","grants":[{"action":"refund","tool_class":"irreversible","gate":"asks","kind_choices":["irreversible","delete"]}],"aggregates":[],"lines":["Refund an order: asks you first"]}]}"#)
        await model.loadAsks()
        XCTAssertEqual(model.asks.map(\.id), ["a1", "a2", "a3", "a4"], "every ask is listed, so each can be declined")
        guard case .draft(let draft)? = model.askFrames["a1"] else { return XCTFail("the confirm is drawn with its draft") }
        XCTAssertEqual(draft.version, "3")
        XCTAssertNil(model.askFrames["a2"], "a body that also asks for a trial isn't drawn")
        XCTAssertNil(model.askFrames["a3"], "a new Card has no frame on this phone yet: Decline only")
        XCTAssertNil(model.askFrames["a4"], "another host is no act at all")
        XCTAssertEqual(model.askAct(model.asks[0]), .confirmDraft(draft: "d_1"))
        XCTAssertNil(model.askAct(model.asks[3]))

        // The draft moved on: the version the body names isn't drawn, so it isn't signed either.
        StubProtocol.responses["GET /v1/me/agent-drafts/d_1"] = (200, #"{"id":"d_1","agent_id":"rae-k3f9","status":"pending","version":"4","cards":[{"id":"c1","grants":[{"action":"refund","tool_class":"irreversible","gate":"asks","kind_choices":["irreversible","delete"]}],"aggregates":[],"lines":["Refund an order: asks you first"]}]}"#)
        await model.loadAsks()
        XCTAssertNil(model.askFrames["a1"])
        let approved = await model.approveAsk(model.asks[0], reason: "Approve")
        XCTAssertFalse(approved, "an ask with no frame is never sent")
        XCTAssertFalse(StubProtocol.sent.contains { $0.url?.path == "/v1/me/agent-drafts/d_1/confirm" })

        // A push says an ask changed: the list is read again with this phone's own session.
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, #"{"asks":[]}"#)
        await model.liveChange("computer_ask", cloudTafID: nil)
        XCTAssertEqual(model.asks, [])
    }
}

/// A signer whose Face ID prompt lets something happen while it's up (`during`, once), as a read of the asks can.
@MainActor
private final class PromptSigner: ApprovalSigning {
    var during: (() async -> Void)?
    var publicKeyDER: Data { Data([0x30, 0x59]) }

    func sign(_ message: Data, reason: String) async throws -> String {
        if let during {
            self.during = nil
            await during()
        }
        return "signature"
    }

    func signConfirmed(_ message: Data) throws -> String { "signature" }
}
