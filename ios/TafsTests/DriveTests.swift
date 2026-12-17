import CryptoKit
import SwiftUI
import UIKit
import XCTest
@testable import Tafs

/// Coach drives the app (docs/drive.md): the iPhone's side of the contract, against a screen built
/// from the app's own controls, in a window of its own.
@MainActor
final class DriveTests: XCTestCase {
    final class Probe: ObservableObject {
        @Published var taps = 0
        @Published var confirmed = 0
        @Published var sheet = false
        @Published var sheetTaps = 0
        @Published var text = ""
        @Published var secret = ""
        @Published var path: [Int] = []
    }

    struct Screen: View {
        @ObservedObject var probe: Probe

        var body: some View {
            NavigationStack(path: $probe.path) {
                ScrollView {
                    VStack(spacing: 16) {
                        Button("Run now") { probe.taps += 1 }.buttonStyle(PrimaryButtonStyle()).driveID("t.run").driveWords("Run now")
                        Button("Approve") { probe.confirmed += 1 }.buttonStyle(PrimaryButtonStyle()).confirming().driveID("t.approve")
                        Button("Open") { probe.sheet = true }.buttonStyle(OutlineButtonStyle()).driveID("t.open").driveWords("Open")
                        NavigationLink(value: 1) { Text("Details") }.buttonStyle(.drivablePlain).driveID("t.push").driveWords("Details")
                        DriveField("Limit", text: $probe.text).textFieldStyle(.roundedBorder)
                        DriveField("The key", text: $probe.secret, kind: .secure).textFieldStyle(.roundedBorder)
                        ForEach(0..<40, id: \.self) { i in Text("Row \(i)").frame(height: 44) }
                    }
                    .padding()
                }
                .navigationDestination(for: Int.self) { _ in Text("Pushed") }
                .sheet(isPresented: $probe.sheet) {
                    VStack {
                        Button("Sheet button") { probe.sheetTaps += 1 }.buttonStyle(PrimaryButtonStyle())
                            .driveID("t.sheet.button").driveWords("Sheet button")
                    }
                    .padding()
                }
            }
        }
    }

    private var window: UIWindow?
    private var drive: DriveSession { DriveSession.shared }
    private var targets: DriveTargets { DriveTargets.shared }

    override func tearDown() {
        window?.isHidden = true
        window = nil
        super.tearDown()
    }

    private func settle(_ seconds: Double) async {
        try? await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
    }

    private func show(_ probe: Probe) async throws -> UIWindow {
        targets.reset()
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let w = UIWindow(windowScene: scene)
        w.windowLevel = .normal + 1
        w.frame = scene.coordinateSpace.bounds
        w.rootViewController = UIHostingController(rootView: Screen(probe: probe))
        w.makeKeyAndVisible()
        window = w
        await settle(1.2)
        return w
    }

    private func act(_ action: String, element: String? = nil, at: CGPoint? = nil, to: CGPoint? = nil, direction: String? = nil, text: String? = nil) async -> TafsCloud.DriveResult {
        await drive.run(TafsCloud.DriveRequest(id: "r", tool: "app_act", action: action, line: "Coach's step", at: at, element: element, to: to, direction: direction, text: text))
    }

    // MARK: The start's signature

    /// docs/drive.md's test vector: the message the approval key signs for a drive's start.
    func testTheStartsSignedMessageIsTheContractsVector() {
        let body = TafsCloud.driveStartBody(session: "s_1", task: "Run Chargebacks", component: "d1")
        XCTAssertEqual(String(decoding: body, as: UTF8.self), #"{"session":"s_1","task":"Run Chargebacks","component":"d1"}"#)
        XCTAssertEqual(SHA256.hash(data: body).map { String(format: "%02x", $0) }.joined(),
                       "fea4f2ebc2091cd2cbf48e1cc3b6285603bcc194cddea23f5737dfdc2a78414f")
        let message = KIFFClient.requestMessage(tenant: "t_acme", method: "POST", uri: TafsCloud.drivePath, body: body, signedAt: "2026-11-06T00:30:00Z")
        XCTAssertEqual(String(decoding: message, as: UTF8.self), """
        kiff.request.v1
        t_acme
        POST
        /v1/coach/drive
        fea4f2ebc2091cd2cbf48e1cc3b6285603bcc194cddea23f5737dfdc2a78414f
        2026-11-06T00:30:00Z
        """)
    }

    // MARK: The stream

    func testTheStreamsEventsAreRead() throws {
        let raw = #"{"id":"q1","tool":"app_act","args":{"action":"swipe","line":"Swiping","at":{"x":10,"y":20},"to":{"x":12,"y":400},"ms":300},"at":"2026-11-06T00:30:00Z","start_within_ms":17000}"#
        guard case .request(let r)? = TafsCloud.driveEvent("request", data: Data(raw.utf8)) else { return XCTFail("no request") }
        XCTAssertEqual(r.id, "q1")
        XCTAssertEqual(r.tool, "app_act")
        XCTAssertEqual(r.action, "swipe")
        XCTAssertEqual(r.at, CGPoint(x: 10, y: 20))
        XCTAssertEqual(r.to, CGPoint(x: 12, y: 400))
        XCTAssertEqual(r.ms, 300)
        XCTAssertEqual(r.startWithinMs, 17000)
        let look = #"{"id":"q2","tool":"app_look","args":{"tree":true,"wait":"sheet_opened","timeout_s":5},"at":"x"}"#
        guard case .request(let l)? = TafsCloud.driveEvent("request", data: Data(look.utf8)) else { return XCTFail("no look") }
        XCTAssertTrue(l.tree)
        XCTAssertEqual(l.wait, "sheet_opened")
        XCTAssertEqual(l.timeoutS, 5)
        XCTAssertEqual(TafsCloud.driveEvent("ended", data: Data(#"{"why":"stopped","words":"the owner stopped it"}"#.utf8)), .ended(why: "stopped", words: "the owner stopped it"))
        XCTAssertEqual(TafsCloud.driveEvent("reopen", data: Data("{}".utf8)), .reopen)
        XCTAssertEqual(TafsCloud.driveEvent("drive", data: Data(#"{"drive":"dr1"}"#.utf8)), .drive("dr1"))
        XCTAssertNil(TafsCloud.driveEvent("other", data: Data("{}".utf8)))
        XCTAssertEqual(DriveSession.sentence("the owner stopped it"), "The owner stopped it")
        XCTAssertEqual(DriveSession.sentence("ელოდება"), "ელოდება", "a Georgian first letter as written, never Mtavruli")
    }

    func testARequestPastItsStartIsTooLateAndNotDone() async throws {
        let probe = Probe()
        _ = try await show(probe)
        let late = TafsCloud.DriveRequest(id: "r", tool: "app_act", startWithinMs: 500, action: "tap", line: "Tapping Run now",
                                          element: "t.run", came: Date().addingTimeInterval(-2))
        let result = await drive.run(late)
        XCTAssertEqual(result.outcome, "refused")
        XCTAssertEqual(result.line, "Too late")
        XCTAssertNotNil(result.image)
        XCTAssertEqual(probe.taps, 0)
    }

    // MARK: Touches

    func testATapRunsTheControlsOwnActionAndNamesWhatItTouched() async throws {
        let probe = Probe()
        _ = try await show(probe)
        let result = await act("tap", element: "t.run")
        XCTAssertEqual(result.outcome, "done", result.line)
        XCTAssertEqual(result.line, "Tapped Run now")
        XCTAssertEqual(result.touched?.words, "Run now")
        XCTAssertEqual(probe.taps, 1)
        let image = try XCTUnwrap(result.image)
        XCTAssertEqual(image.mediaType, "image/jpeg")
        XCTAssertLessThanOrEqual(Data(base64Encoded: image.data)?.count ?? .max, 200_000)
    }

    func testATouchOnAConfirmingControlIsRefusedBeforeAnythingRuns() async throws {
        let probe = Probe()
        _ = try await show(probe)
        let byElement = await act("tap", element: "t.approve")
        XCTAssertEqual(byElement.outcome, "refused")
        XCTAssertEqual(byElement.line, "That's yours to confirm")
        XCTAssertNotNil(byElement.image)
        let approve = try XCTUnwrap(targets.shown(id: "t.approve"))
        let geo = DriveCapture.geometry()
        let px = geo.toPixels(approve.frame)
        let byPoint = await act("long_press", at: CGPoint(x: px.midX, y: px.midY))
        XCTAssertEqual(byPoint.line, "That's yours to confirm")
        XCTAssertEqual(probe.confirmed, 0)
        let nothing = await act("tap", at: CGPoint(x: 2, y: geo.pixels.height - 2))
        XCTAssertEqual(nothing.outcome, "refused")
        XCTAssertEqual(nothing.line, "Nothing Coach can use there")
        let gone = await act("tap", element: "t.nowhere")
        XCTAssertEqual(gone.line, "That isn't on screen now")
        let unknown = await act("pinch")
        XCTAssertEqual(unknown.line, "This app can't do that step")
    }

    /// Setting a waiting Coach chat aside is the person's to confirm (docs/drive.md): Coach's touch on a row's
    /// Set aside, or on Set all aside, is refused before anything runs, and nothing reaches tafs cloud. The
    /// real Needs you controls, on a signed-in model with tafs cloud's words.
    func testATouchOnSetAsideIsRefusedBeforeAnythingRuns() async throws {
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let model = AppModel(signer: FaceIDSigner(),
                             kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
                             cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session),
                             planque: PlanqueClient(baseURL: URL(string: "https://planque.test")!, session: session))
        let row = #"{"taf":"taf-setup","session":"s1","words":{"line":"Coach is waiting for your approval.","open":"Open Coach","set_aside":"Set aside"}}"#
        let rows = row + "," + row.replacingOccurrences(of: "\"s1\"", with: "\"s2\"")
        let clear = #"{"words":{"button":"Set all aside","title":"End 2 waiting Coach chats?","text":"Nothing is approved or sent.","yes":"Set all aside","no":"Keep them"}}"#
        StubProtocol.responses["GET /v1/home"] = (200, #"{"tafs":[],"others":[],"removing":[],"coach_waiting":[\#(rows)],"coach_waiting_clear":\#(clear),"needs_you":{"count":2,"words":"2 need you."}}"#)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":null}"#)
        StubProtocol.responses["POST /v1/home/coach-waiting/s1/set-aside"] = (200, #"{"set_aside":["s1"],"withdrawn":0}"#)
        StubProtocol.responses["POST /v1/home/coach-waiting/set-aside"] = (200, #"{"set_aside":["s1","s2"],"withdrawn":0}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        let waiting = try XCTUnwrap(model.coachWaiting.first)
        XCTAssertTrue(model.canSetAside(waiting))
        let all = try XCTUnwrap(model.setAllAside)

        targets.reset()
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let w = UIWindow(windowScene: scene)
        w.windowLevel = .normal + 1
        w.frame = scene.coordinateSpace.bounds
        w.rootViewController = UIHostingController(rootView: VStack(spacing: 16) {
            SetAllAsideButton(clear: all)
            CoachWaitingCard(waiting: waiting)
        }.padding().environmentObject(model))
        w.makeKeyAndVisible()
        window = w
        await settle(1.2)
        StubProtocol.sent = []

        let one = await act("tap", element: "needs-you.set-aside.s1")
        XCTAssertEqual(one.outcome, "refused")
        XCTAssertEqual(one.line, "That's yours to confirm")
        let setAll = await act("tap", element: "needs-you.set-all-aside")
        XCTAssertEqual(setAll.outcome, "refused")
        XCTAssertEqual(setAll.line, "That's yours to confirm")
        // By its place on the screenshot too.
        let button = try XCTUnwrap(targets.shown(id: "needs-you.set-aside.s1"))
        let px = DriveCapture.geometry().toPixels(button.frame)
        let byPoint = await act("tap", at: CGPoint(x: px.midX, y: px.midY))
        XCTAssertEqual(byPoint.line, "That's yours to confirm")
        await settle(0.3)
        XCTAssertTrue(StubProtocol.sent.filter { $0.url?.path.hasPrefix("/v1/home/coach-waiting/") == true }.isEmpty, "nothing reached tafs cloud")
        XCTAssertTrue(model.settingAside.isEmpty)
        XCTAssertEqual(model.coachWaiting.map(\.session), ["s1", "s2"], "both rows stay")
    }

    /// A point on the scaled screenshot, on a sheet: the sheet's control is hit, and the screen behind
    /// the sheet can't be reached.
    func testAPointOnTheScaledScreenshotReachesTheSheet() async throws {
        let probe = Probe()
        _ = try await show(probe)
        let open = await act("tap", element: "t.open")
        XCTAssertEqual(open.outcome, "done", open.line)
        await settle(1.0)
        XCTAssertTrue(probe.sheet)
        let geo = DriveCapture.geometry()
        XCTAssertEqual(max(geo.pixels.width, geo.pixels.height), 1100, accuracy: 1)
        XCTAssertLessThan(geo.scale, 3)
        let button = try XCTUnwrap(targets.shown(id: "t.sheet.button"), "the sheet's button isn't reachable")
        let px = geo.toPixels(button.frame)
        let back = geo.toScreen(CGPoint(x: px.midX, y: px.midY))
        XCTAssertEqual(back.x, button.frame.midX, accuracy: 0.01)
        XCTAssertEqual(back.y, button.frame.midY, accuracy: 0.01)
        XCTAssertNil(targets.shown(id: "t.run"), "the screen behind the sheet is reachable")
        let tap = await act("tap", at: CGPoint(x: px.midX, y: px.midY))
        XCTAssertEqual(tap.line, "Tapped Sheet button")
        XCTAssertEqual(probe.sheetTaps, 1)
        let closed = await act("back")
        XCTAssertEqual(closed.line, "Went back")
        await settle(1.0)
        XCTAssertFalse(probe.sheet)
    }

    func testANavigationLinkGoesAndBackComesBack() async throws {
        let probe = Probe()
        _ = try await show(probe)
        let push = await act("tap", element: "t.push")
        XCTAssertEqual(push.outcome, "done", push.line)
        await settle(1.0)
        XCTAssertEqual(probe.path, [1])
        let back = await act("back")
        XCTAssertEqual(back.line, "Went back")
        await settle(1.0)
        XCTAssertEqual(probe.path, [])
        let none = await act("back")
        XCTAssertEqual(none.line, "Nothing to go back to")
    }

    func testTypingGoesIntoTheFocusedField() async throws {
        let probe = Probe()
        _ = try await show(probe)
        let none = await act("type", text: "50")
        XCTAssertEqual(none.line, "No field is focused")
        let focus = await act("tap", element: "field.limit")
        XCTAssertEqual(focus.outcome, "done", focus.line)
        let typed = await act("type", text: "50")
        XCTAssertEqual(typed.line, "Typed into Limit")
        XCTAssertEqual(probe.text, "50")
    }

    /// A secret field is the person's to fill: typing into it is refused, and nothing is typed.
    func testTypingIntoASecretFieldIsRefused() async throws {
        let probe = Probe()
        _ = try await show(probe)
        let focus = await act("tap", element: "field.the-key")
        XCTAssertEqual(focus.outcome, "done", focus.line)
        let typed = await act("type", text: "sk_live_123")
        XCTAssertEqual(typed.outcome, "refused")
        XCTAssertEqual(typed.line, "That's yours to fill")
        XCTAssertNotNil(typed.image)
        XCTAssertEqual(probe.secret, "")
    }

    /// While the app resigns active, no step runs: each is refused as too late until it's active again.
    func testNoStepRunsWhileTheAppResigns() async throws {
        let probe = Probe()
        _ = try await show(probe)
        drive.resigned()
        let request = TafsCloud.DriveRequest(id: "r", tool: "app_act", action: "tap", line: "Tapping Run now", element: "t.run")
        let paused = await drive.answer(request)
        XCTAssertEqual(paused.outcome, "refused")
        XCTAssertEqual(paused.line, "Too late")
        XCTAssertEqual(probe.taps, 0)
        drive.becameActive()
        let active = await drive.answer(request)
        XCTAssertEqual(active.line, "Tapped Run now")
        XCTAssertEqual(probe.taps, 1)
    }

    final class Approval: ObservableObject {
        @Published var open = false
        @Published var approved = 0
        @Published var dismissed = 0
    }

    /// An approval in a sheet, behind ApprovalGate, as the app's approvals are.
    struct ApprovalScreen: View {
        @ObservedObject var approval: Approval
        let model: AppModel

        var body: some View {
            VStack {
                Button("Review the request") { approval.open = true }.buttonStyle(PrimaryButtonStyle()).driveID("t.review")
            }
            .sheet(isPresented: $approval.open, onDismiss: { approval.dismissed += 1 }) {
                VStack {
                    Text("Stripe for Refunds").driveTerms("Stripe for Refunds")
                    ApprovalGate {
                        Button("Approve with Face ID") { approval.approved += 1 }.buttonStyle(PrimaryButtonStyle()).driveID("t.approve.sheet")
                    }
                }
                .padding()
                .environmentObject(model)
            }
            .environmentObject(model)
        }
    }

    /// Back on an approval in progress dismisses it, as the person's own dismissal: it ends not approved,
    /// nothing signs, and nothing asks again. Coach's tap on its Approve is refused before anything runs.
    func testBackOnAnApprovalEndsItNotApproved() async throws {
        targets.reset()
        let approval = Approval()
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let w = UIWindow(windowScene: scene)
        w.windowLevel = .normal + 1
        w.frame = scene.coordinateSpace.bounds
        w.rootViewController = UIHostingController(rootView: ApprovalScreen(approval: approval, model: AppModel(signer: StubSigner())))
        w.makeKeyAndVisible()
        window = w
        await settle(1.2)
        let open = await act("tap", element: "t.review")
        XCTAssertEqual(open.outcome, "done", open.line)
        await settle(1.0)
        XCTAssertTrue(approval.open)
        let tap = await act("tap", element: "t.approve.sheet")
        XCTAssertEqual(tap.line, "That's yours to confirm")
        let look = await drive.run(TafsCloud.DriveRequest(id: "r", tool: "app_look", tree: true))
        XCTAssertTrue(look.tree?.contains { $0.words == "An approval is open: Stripe for Refunds" && $0.actions.isEmpty } == true)
        let back = await act("back")
        XCTAssertEqual(back.line, "Went back")
        await settle(1.5)
        XCTAssertFalse(approval.open, "the approval is still open")
        XCTAssertEqual(approval.dismissed, 1)
        XCTAssertEqual(approval.approved, 0, "a dismissed approval approved")
        await settle(1.0)
        XCTAssertFalse(approval.open, "the approval asked again")
        XCTAssertNil(DriveTargets.topPresented(), "something was presented again")
    }

    func testAScrollShowsWhatsBelow() async throws {
        let probe = Probe()
        _ = try await show(probe)
        let down = await act("scroll", direction: "down")
        XCTAssertEqual(down.line, "Scrolled down")
        await settle(0.6)
        let up = await act("scroll", direction: "up")
        XCTAssertEqual(up.line, "Scrolled up")
        await settle(0.6)
        let again = await act("scroll", direction: "up")
        XCTAssertEqual(again.line, "Can't scroll up there")
    }

    // MARK: The look

    func testTheTreeNamesControlsMarksAndHidesSecrets() async throws {
        let probe = Probe()
        _ = try await show(probe)
        let look = await drive.run(TafsCloud.DriveRequest(id: "r", tool: "app_look", tree: true, diagnostics: true))
        XCTAssertEqual(look.line, "Looked")
        let tree = try XCTUnwrap(look.tree)
        let run = try XCTUnwrap(tree.first { $0.id == "t.run" })
        XCTAssertEqual(run.words, "Run now")
        XCTAssertEqual(run.role, "button")
        XCTAssertEqual(run.actions, ["tap"])
        XCTAssertNil(run.confirm)
        XCTAssertEqual(tree.first { $0.id == "t.approve" }?.confirm, true)
        let key = try XCTUnwrap(tree.first { $0.id == "field.the-key" })
        XCTAssertEqual(key.words, "Secret field")
        XCTAssertEqual(key.role, "text_field")
        XCTAssertTrue(key.actions.contains("type"))
        // Bounds in the screenshot's pixels.
        let geo = DriveCapture.geometry()
        let frame = try XCTUnwrap(targets.shown(id: "t.run")).frame
        XCTAssertEqual(Double(run.bounds.x), Double(frame.minX * geo.scale), accuracy: 1)
        XCTAssertEqual(Double(run.bounds.w), Double(frame.width * geo.scale), accuracy: 1)
        let diagnostics = try XCTUnwrap(look.diagnostics)
        XCTAssertTrue(diagnostics.app.platform.hasPrefix("ios "))
        let json = try XCTUnwrap(String(data: JSONEncoder().encode(look), encoding: .utf8))
        XCTAssertTrue(json.contains(#""size_class""#))
        XCTAssertLessThan((try JSONEncoder().encode(tree)).count, 60_000)
        let waited = await drive.run(TafsCloud.DriveRequest(id: "r", tool: "app_look", wait: "sheet_opened", timeoutS: 1))
        XCTAssertEqual(waited.line, "Looked: sheet_opened didn't come in time")
        XCTAssertEqual(waited.waited, TafsCloud.DriveResult.Waited(event: "sheet_opened", came: false))
    }

    func testFailedRequestsKeepOnlyTheirRoute() {
        XCTAssertEqual(DriveDiagnostics.route("/v1/tafs/7c1e2b9a-0000-4000-8000-000000000001/work?after=3"), "/v1/tafs/{id}/work")
        XCTAssertEqual(DriveDiagnostics.route("/v1/coach/drive/dr_12/results/q_3"), "/v1/coach/drive/{id}/results/{id}")
        XCTAssertEqual(DriveDiagnostics.route("/v1/home"), "/v1/home")
        DriveDiagnostics.shared.reset()
        for i in 0..<40 { DriveDiagnostics.shared.failed(method: "GET", path: "/v1/tafs/t\(i)/work", status: 500) }
        let read = DriveDiagnostics.shared.read()
        XCTAssertEqual(read.requests.count, 30)
        XCTAssertEqual(read.requests.last?.route, "GET /v1/tafs/{id}/work")
    }

    // MARK: The marks, checked in the sources

    private static let sources = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs")

    private func source(_ path: String) throws -> String {
        Self.readable(try String(contentsOf: Self.sources.appendingPathComponent(path), encoding: .utf8))
    }

    /// The app's words in English, by their accessor as the sources write it ("Words.NeedsYou.approveOnce"),
    /// from Words.swift and the shared app/strings/en/, one file per feature.
    static let english: [String: String] = {
        let root = DriveTests.sources.deletingLastPathComponent().deletingLastPathComponent()
        let folder = root.appendingPathComponent("app/strings/en")
        let files = ((try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? [])
            .filter { $0.pathExtension == "json" }
        var json: [String: Any] = [:]
        for file in files {
            guard let data = try? Data(contentsOf: file), let part = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { continue }
            json.merge(part) { first, _ in first }
        }
        guard !json.isEmpty,
              let swift = try? String(contentsOf: DriveTests.sources.appendingPathComponent("Design/Words.swift"), encoding: .utf8) else { return [:] }
        let accessor = try! NSRegularExpression(pattern: #"static (?:var|func) (`?\w+`?).*Words\.(?:line|count)\("([^"]+)""#)
        var out: [String: String] = [:]
        var path: [String] = []
        for line in swift.components(separatedBy: "\n") {
            let t = line.trimmingCharacters(in: .whitespaces)
            if t.hasPrefix("enum "), t.hasSuffix(" {") { path.append(String(t.dropFirst(5).dropLast(2))); continue }
            if t == "}" { _ = path.popLast(); continue }
            guard let m = accessor.firstMatch(in: line, range: NSRange(line.startIndex..., in: line)),
                  let name = Range(m.range(at: 1), in: line), let key = Range(m.range(at: 2), in: line) else { continue }
            let value = json[String(line[key])]
            out[(path + [String(line[name])]).joined(separator: ".")] = (value as? String) ?? (value as? [String: String])?["other"]
        }
        return out
    }()

    /// A source with each of the app's words written where it's used, as the English literal it reads as, so
    /// these tests read a control's words whether they're a literal or a `Words` accessor.
    static func readable(_ text: String) -> String {
        let use = try! NSRegularExpression(pattern: #"Words(?:\.`?[A-Za-z_][A-Za-z0-9_]*`?)+"#)
        var out = text
        for m in use.matches(in: text, range: NSRange(text.startIndex..., in: text)).reversed() {
            guard let r = Range(m.range, in: text) else { continue }
            var path = String(text[r])
            while english[path] == nil, let dot = path.lastIndex(of: ".") { path = String(path[..<dot]) }
            guard let words = english[path],
                  let at = Range(NSRange(location: m.range.location, length: (path as NSString).length), in: out) else { continue }
            out.replaceSubrange(at, with: "\"\(words)\"")
        }
        return out
    }

    func testTheSourcesReadTheAppsWordsAsEnglish() {
        XCTAssertGreaterThan(Self.english.count, 1000, "Words.swift or app/strings/en/ wasn't read")
        XCTAssertEqual(Self.english["Words.NeedsYou.approveOnce"], "Approve once")
        XCTAssertEqual(Self.readable("Button(Words.NeedsYou.approveOnce) {"), #"Button("Approve once") {"#)
        XCTAssertEqual(Self.readable("Text(Words.Work.requestsNeedYou(count: n))"), #"Text("{count} requests need you"(count: n))"#)
        XCTAssertEqual(Self.readable("Words.line(key)"), "Words.line(key)", "only an accessor is read")
    }

    /// Every control docs/drive.md lists as confirming carries the confirm mark: approve, disconnect,
    /// remove, halt and resume, the answers to "Did this happen?", extra room, buying, dismissing a card
    /// that signs. Approvals and those answers go through ApprovalGate, which marks them.
    static let confirming: [(String, String)] = [
        ("Views/TafSetupViews.swift", #"Button("Approve") { approving = item }"#),
        ("Views/QuestionsCard.swift", #"Button { send() } label: { Text("Send answers") }"#),
        ("Views/TafSetupViews.swift", #"Button("Remove") {"#),
        ("Views/TafSetupViews.swift", #"Button(cloud.paused ? "Resume every start""#),
        ("Views/TafDetailView.swift", #"Button(taf.state == .paused ? "Resume" : "Pause")"#),
        ("Views/TafDetailView.swift", #"Button("Remove for good")"#),
        ("Views/TafDetailView.swift", #"Button(ConnectionFixWords.endWord(grant))"#),
        ("Views/UsageView.swift", #"Button("Approve") {"#),
        // A pack's row is one button, the whole row (its line and its price).
        ("Views/PlanViews.swift", #"await model.buyPack(pack)"#),
        // A plan bought from its card: the one plans screen's Choose.
        ("Views/PlanCards.swift", #"Button { choose(plan) } label: {"#),
        ("Views/HaltScreen.swift", #"Button(busy ? "Halting…""#),
        ("Views/HaltScreen.swift", #"Button("Halt again")"#),
        ("Views/HaltScreen.swift", #"Button(busy ? "Resuming…""#),
        ("Views/ConnectAppsView.swift", #"Button(busy == g.id ? "Removing access…""#),
        ("Views/ConnectAppsView.swift", #"Button(g.takesKey ? ConnectionFixWords.replaceKey : ConnectionFixWords.signInAgain)"#),
        ("Views/TafPresentationViews.swift", #"Button(g.takesKey ? ConnectionFixWords.replaceKey : ConnectionFixWords.signInAgain)"#),
        ("Views/TafPresentationViews.swift", #"Button(ask.dismiss_title"#),
        ("Views/TafPresentationViews.swift", #"Button("Remove access", role: .destructive) { disconnect = true }"#),
        ("Views/DoorsView.swift", #"Button("Remove door""#),
        ("Views/DoorsView.swift", #"Button("Do it") { asking = true }"#),
        ("Views/DoorsView.swift", #"Button(doors.busy ? "Sending…" : "Send to {taf}"(taf: taf?.name ?? "your taf")) {"#),
        ("Views/DeleteAccountView.swift", #"Button(role: .destructive) {"#),
        ("Views/DevicesView.swift", #"Button("Sign out") { removing = device }"#),
        // Set aside and Set all aside: ending a waiting Coach chat is the person's to confirm.
        ("Views/NeedsYouView.swift", #"Button(waiting.words.setAside) { setAside() }"#),
        ("Views/NeedsYouView.swift", #"Button(clear.words.button) { confirming = true }"#),
        ("Views/NeedsYouView.swift", #"Button(clear.words.yes, role: .destructive)"#),
        // The row's swipe and its accessibility action: the row carries the mark.
        ("Views/NeedsYouView.swift", #".accessibilityAction(named: Text(waiting.words.setAside)) { setAside() }"#),
        // Coach's Send, which starts Coach while it isn't started (docs/ios-app.md).
        ("Views/SetupChatView.swift", #"Button(action: send) {"#),
    ]

    func testEveryListedConfirmingControlCarriesTheMark() throws {
        for (file, start) in Self.confirming {
            let s = try source(file)
            let at = try XCTUnwrap(s.range(of: start), "\(file): \(start) isn't there any more: list where it went")
            let rest = s[at.upperBound...]
            let end = rest.range(of: "Button(")?.lowerBound ?? rest.endIndex
            XCTAssertTrue(rest[..<end].contains(".confirming()"), "\(file): \(start) has no confirm mark")
        }
        let gate = try source("Views/ApprovalSetupView.swift")
        XCTAssertEqual(gate.components(separatedBy: "button().confirming()").count - 1, 2, "ApprovalGate doesn't mark its approvals")
        let gated = try ["Views/NeedsYouView.swift", "Views/DriveViews.swift", "Views/SetupChatView.swift", "Views/AppEventApprovalSheet.swift", "Views/ConnectAppsView.swift"]
            .map { try source($0) }.joined()
        for words in [#"Button("Yes, it did")"#, #"Button("No")"#, "Approve once with", "Extra room with", #""Approve with {biometry}""#] {
            let at = try XCTUnwrap(gated.range(of: words), words)
            let before = gated[..<at.lowerBound].suffix(400)
            XCTAssertTrue(before.contains("ApprovalGate {"), "\(words) isn't in an ApprovalGate")
        }
        XCTAssertTrue(try source("Views/TafKnobRemote.swift").contains(#".environment(\.driveConfirm, power)"#))
        // A Coach card's options (Agree on a rules notice among them) are registered with the mark, since their words
        // are the card's own, not a literal the list above can name.
        let setup = try source("Views/SetupChatView.swift")
        let options = try XCTUnwrap(setup.range(of: "Button(option.label) {"), "the confirm card's options moved: list where")
        let after = setup[options.upperBound...]
        let next = after.range(of: "Button(")?.lowerBound ?? after.endIndex
        XCTAssertTrue(after[..<next].contains(".drivable(option.label, confirm: true)"), "a Coach card's options have no confirm mark")
    }

    /// The words of a control that confirms, as both apps' contract tests read them.
    static let confirmingWords = try! NSRegularExpression(
        pattern: #""[^"\n]*\b(Delete|Remove|Disconnect|Halt|Revoke|Sign out|Buy|Resume|Approve|Install|Refuse|Pair|Unpair|Forget|Go back)\b"#)

    /// Containers a drive never reaches on iOS: nothing in them is registered, and back dismisses an alert or a
    /// dialog as its cancel. A control inside one needs no mark.
    static let outOfReach = [".alert(", ".confirmationDialog(", ".swipeActions", ".contextMenu", "Menu {"]

    /// The few controls whose words match but that don't confirm, or are marked elsewhere.
    static let notConfirming: Set<String> = [
        // The knob's power button: marked inside remoteButton, by `power`.
        #"remoteButton(paused ? "Resume" : "Pause""#,
    ]

    /// Every control whose words say it confirms (a Button, a Label, a drivable) carries the confirm mark, or
    /// is in an ApprovalGate, or in a container a drive never reaches.
    func testEveryControlWhoseWordsConfirmCarriesTheMark() throws {
        let files = try XCTUnwrap(FileManager.default.enumerator(at: Self.sources, includingPropertiesForKeys: nil))
            .compactMap { $0 as? URL }.filter { $0.pathExtension == "swift" && $0.lastPathComponent != "DriveTargets.swift" }
        // Word constants whose value confirms ("static let disconnect = \"Disconnect\"", or read each time as
        // "static var disconnect: String { \"Disconnect\" }"): a control labelled with one is read as if its words were
        // written there.
        var constants: [String] = []
        let constant = try NSRegularExpression(pattern: #"static (?:let|var) ([A-Za-z_][A-Za-z0-9_]*)\s*(?::\s*String)?\s*(?:=|\{)\s*(".*")"#)
        for url in files {
            let text = Self.readable(try String(contentsOf: url, encoding: .utf8))
            for m in constant.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
                guard let name = Range(m.range(at: 1), in: text), let value = Range(m.range(at: 2), in: text) else { continue }
                let v = String(text[value])
                if Self.confirmingWords.firstMatch(in: v, range: NSRange(v.startIndex..., in: v)) != nil { constants.append(String(text[name])) }
            }
        }
        XCTAssertTrue(constants.contains("approveNote"), "the word constants weren't read")
        func usesConstant(_ line: String) -> Bool {
            constants.contains { name in line.contains("." + name + ")") || line.contains("." + name + ",") || line.contains("(" + name + ")") }
        }
        var checked = 0
        for url in files {
            let lines = Self.readable(try String(contentsOf: url, encoding: .utf8)).components(separatedBy: "\n")
            func indent(_ l: String) -> Int { l.prefix { $0 == " " }.count }
            for (i, line) in lines.enumerated() {
                let t = line.trimmingCharacters(in: .whitespaces)
                if t.hasPrefix("//") || line.contains("accessibilityLabel(") { continue }
                let control = line.contains("Button(") || line.contains("Label(") || line.contains(".drivable(")
                    || (line.contains("Text(") && lines[max(0, i - 2)...i].contains { $0.contains("label:") })
                guard control, Self.confirmingWords.firstMatch(in: line, range: NSRange(line.startIndex..., in: line)) != nil || usesConstant(line) else { continue }
                if line.contains("static let") || line.contains("static var") { continue }
                if Self.notConfirming.contains(where: line.contains) { continue }
                checked += 1
                var statement = [line]
                for l in lines[(i + 1)..<min(lines.count, i + 15)] {
                    if l.contains("Button(") || l.contains("Button {") { break }
                    statement.append(l)
                }
                if statement.joined(separator: "\n").contains(".confirming()") { continue }
                if lines[max(0, i - 4)..<i].contains(where: { $0.contains("ApprovalGate {") }) { continue }
                let reach = lines[max(0, i - 20)..<i].reversed().contains { l in indent(l) < indent(line) && Self.outOfReach.contains(where: l.contains) }
                XCTAssertTrue(reach, "\(url.lastPathComponent):\(i + 1): \(t) confirms but has no confirm mark")
            }
        }
        XCTAssertGreaterThan(checked, 30)
    }

    /// Every field goes through the wrapper, and a field for a key, a password or a recovery code is secret.
    func testEveryFieldIsTheWrappersAndSecretsAreMarked() throws {
        let files = try XCTUnwrap(FileManager.default.enumerator(at: Self.sources, includingPropertiesForKeys: nil))
            .compactMap { $0 as? URL }.filter { $0.pathExtension == "swift" }
        XCTAssertGreaterThan(files.count, 50)
        for url in files where url.lastPathComponent != "DriveFields.swift" {
            let s = Self.readable(try String(contentsOf: url, encoding: .utf8))
            for raw in ["TextField(", "SecureField(", "TextEditor("] {
                XCTAssertFalse(s.contains(raw), "\(url.lastPathComponent) has a raw \(raw): use DriveField")
            }
            for line in s.components(separatedBy: "\n") where line.contains("DriveField(\"") {
                let lower = line.lowercased()
                if ["key", "password", "recovery"].contains(where: lower.contains) && !lower.contains("search") {
                    XCTAssertTrue(line.contains("kind: .secure") || line.contains("secret: true"), "\(url.lastPathComponent): \(line.trimmingCharacters(in: .whitespaces)) isn't marked secret")
                }
            }
        }
    }
}
