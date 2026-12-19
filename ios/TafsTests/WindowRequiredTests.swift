import XCTest
@testable import Tafs

/// planque's routine routes (its `s.signed`) go, with `PLANQUE_WINDOW_REQUIRED` on, only with the approval key or with the
/// device key inside an open approval window. Every call the app makes to one is read here from the source: in
/// `routineInWindow`, the connect step's `inWindow`, `withApprovalKey`, or signed by the approval key itself (`signature:`,
/// `approvalKey:`); or in the steps that put their calls in a window or under the approval key before they run them
/// (Coach's asked call and what it calls).
final class WindowRequiredTests: XCTestCase {
    /// The client's routine routes, by the function the app calls.
    static let routine = ["approve", "connectFresh", "confirm", "giveKey", "subscribe", "askPicking", "setPicked", "eraseAccount",
                          "openChromePairing", "claimChromePairing", "confirmChromePairing", "switchChrome", "siteSignIn",
                          "startRunWatch", "approveReask", "enrol", "approveAsked"]

    /// Functions whose every planque call runs inside a window or under the approval key, set by their caller: Coach's
    /// asked call (`useWindow`, else the approval key) and the sign-in's confirm (only through a window).
    static let windowedScopes = ["func makeAskedCall(", "func confirmSignIn("]

    /// The routine calls in `text` that are in no window and under no approval key: `file:line` and the line.
    static func unwindowed(_ text: String, file: String) -> [String] {
        let lines = text.components(separatedBy: "\n")
        let call = try! NSRegularExpression(pattern: #"planque\.(\#(routine.joined(separator: "|")))\("#)
        var scope = ""
        var found: [String] = []
        for (i, line) in lines.enumerated() {
            if line.hasPrefix("    func ") || line.hasPrefix("    private func ") || line.hasPrefix("    nonisolated ") || line.hasPrefix("    static func ") {
                scope = line
            }
            let range = NSRange(line.startIndex..., in: line)
            guard call.firstMatch(in: line, range: range) != nil else { continue }
            let near = lines[max(0, i - 3)...i].joined(separator: "\n")
            if near.contains("routineInWindow") || near.contains("inWindow {") || near.contains("withApprovalKey") { continue }
            if line.contains("signature:") || line.contains("approvalKey:") { continue }
            if windowedScopes.contains(where: { scope.contains($0) }) { continue }
            found.append("\(file):\(i + 1): \(line.trimmingCharacters(in: .whitespaces))")
        }
        return found
    }

    /// The steps whose planque calls are windowed by their caller: every call to one must itself be in a window, under
    /// the approval key, or inside another windowed step. (Coach's asked call sets its window a few lines before it.)
    static let windowedSteps = ["confirmSignIn"]

    /// The calls in `text` to a windowed step that run in no window: `file:line` and the line.
    static func unwindowedSteps(_ text: String, file: String) -> [String] {
        let lines = text.components(separatedBy: "\n")
        let call = try! NSRegularExpression(pattern: #"(?<!func )\b(\#(windowedSteps.joined(separator: "|")))\("#)
        var scope = ""
        var found: [String] = []
        for (i, line) in lines.enumerated() {
            if line.hasPrefix("    func ") || line.hasPrefix("    private func ") || line.hasPrefix("    nonisolated ") || line.hasPrefix("    static func ") {
                scope = line
            }
            let range = NSRange(line.startIndex..., in: line)
            guard call.firstMatch(in: line, range: range) != nil, !line.contains("func ") else { continue }
            let near = lines[max(0, i - 3)...i].joined(separator: "\n")
            if near.contains("routineInWindow") || near.contains("inWindow {") || near.contains("withApprovalKey") { continue }
            if windowedScopes.contains(where: { scope.contains($0) }) { continue }
            found.append("\(file):\(i + 1): \(line.trimmingCharacters(in: .whitespaces))")
        }
        return found
    }

    func testEveryCallToAWindowedStepIsItselfInAWindow() throws {
        let app = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/App")
        let files = try FileManager.default.contentsOfDirectory(at: app, includingPropertiesForKeys: nil).filter { $0.pathExtension == "swift" }
        var found: [String] = []
        for file in files { found += Self.unwindowedSteps(try String(contentsOf: file, encoding: .utf8), file: file.lastPathComponent) }
        XCTAssertEqual(found, [], "a windowed step called with the device key alone")
        // The plant: the sign-in's confirm, called bare, is found; in a window, it isn't.
        let bare = "    private func connectedAfter() async throws {\n        let connected = try await confirmSignIn(grantID: g, vendor: nil, code: c)\n    }"
        XCTAssertEqual(Self.unwindowedSteps(bare, file: "Plant.swift").count, 1, "found")
        let wrapped = bare.replacingOccurrences(of: "try await confirmSignIn(", with: "try await routineInWindow { try await self.confirmSignIn(")
        XCTAssertEqual(Self.unwindowedSteps(wrapped, file: "Plant.swift"), [], "in a window")
    }

    /// The steps that send the person to the vendor's page: a window around one would run out while they sign in (five
    /// minutes), and its retry would send them to the vendor a second time. Only the confirm after it is windowed.
    static let vendorSteps = ["connectedAfter", "signInAtVendor"]

    /// The lines in `text` that open a window around a vendor step: `file:line` and the line.
    static func windowsAroundTheVendor(_ text: String, file: String) -> [String] {
        let step = try! NSRegularExpression(pattern: #"[iI]nWindow\b.*\b(\#(vendorSteps.joined(separator: "|")))\("#)
        return text.components(separatedBy: "\n").enumerated().compactMap { i, line in
            step.firstMatch(in: line, range: NSRange(line.startIndex..., in: line)) == nil ? nil
                : "\(file):\(i + 1): \(line.trimmingCharacters(in: .whitespaces))"
        }
    }

    func testNoWindowIsOpenWhileThePersonIsAtTheVendor() throws {
        let app = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/App")
        let files = try FileManager.default.contentsOfDirectory(at: app, includingPropertiesForKeys: nil).filter { $0.pathExtension == "swift" }
        var found: [String] = []
        for file in files { found += Self.windowsAroundTheVendor(try String(contentsOf: file, encoding: .utf8), file: file.lastPathComponent) }
        XCTAssertEqual(found, [], "a window open across the vendor's sign-in")
        // The plant: the whole sign-in in a window is found; the call alone isn't.
        let wrapped = "        tools = try await routineInWindow { try await self.connectedAfter(approved, grantID: g, tenant: t, gen: n) }"
        XCTAssertEqual(Self.windowsAroundTheVendor(wrapped, file: "Plant.swift").count, 1, "found")
        XCTAssertEqual(Self.windowsAroundTheVendor("        tools = try await connectedAfter(approved, grantID: g, tenant: t, gen: n)", file: "Plant.swift"), [], "bare")
    }

    func testEveryRoutinePlanqueCallIsInAWindowOrUnderTheApprovalKey() throws {
        let app = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/App")
        let files = try FileManager.default.contentsOfDirectory(at: app, includingPropertiesForKeys: nil).filter { $0.pathExtension == "swift" }
        XCTAssertFalse(files.isEmpty, "the app's sources are read")
        var found: [String] = []
        var calls = 0
        for file in files {
            let text = try String(contentsOf: file, encoding: .utf8)
            calls += text.components(separatedBy: "planque.").count - 1
            found += Self.unwindowed(text, file: file.lastPathComponent)
        }
        XCTAssertGreaterThan(calls, 0, "planque's calls are found")
        XCTAssertEqual(found, [], "a routine planque call with the device key alone")
    }

    /// planque's routine routes (its docs/routine-routes.json): the method and the path after `accounts/{tenant}/`, `{}` for an id.
    static let routineRoutes: Set<String> = [
        "DELETE ", "DELETE finished-grants", "POST chromes/pairings", "POST chromes/pairings/{}/claim", "POST chromes/pairings/{}/confirm",
        "POST enrolment", "POST grants/{}/approve", "POST grants/{}/confirm", "POST grants/{}/connect-fresh", "POST grants/{}/hands/{}/send",
        "POST grants/{}/hands/{}/view", "POST grants/{}/key", "POST grants/{}/picked", "POST grants/{}/picking", "POST grants/{}/sign-in",
        "POST grants/{}/sites", "POST grants/{}/sites/approve", "POST grants/{}/triggers", "POST grants/{}/watch",
        "PUT chromes/pictures", "PUT chromes/{}/pictures", "PUT grants/{}/chrome",
    ]

    /// The client's functions that write to a routine route, by their `send(` and `raw(` lines' method and literal path.
    static func routineWriters(_ client: String) -> Set<String> {
        let fn = try! NSRegularExpression(pattern: #"^    (?:(?:private|nonisolated|static|public) )*func (\w+)"#)
        let call = try! NSRegularExpression(pattern: #"(?:send|raw)\("(GET|POST|PUT|DELETE)", "([^"]*)""#)
        let id = try! NSRegularExpression(pattern: #"\\\((?:[^()]|\([^()]*\))*\)"#)
        var current = ""
        var writers: Set<String> = []
        for line in client.components(separatedBy: "\n") {
            let range = NSRange(line.startIndex..., in: line)
            if let m = fn.firstMatch(in: line, range: range), let r = Range(m.range(at: 1), in: line) { current = String(line[r]) }
            guard let m = call.firstMatch(in: line, range: range), let method = Range(m.range(at: 1), in: line),
                  let path = Range(m.range(at: 2), in: line) else { continue }
            let raw = String(line[path])
            let shape = id.stringByReplacingMatches(in: raw, range: NSRange(raw.startIndex..., in: raw), withTemplate: "{}")
            if routineRoutes.contains("\(line[method]) \(shape)") { writers.insert(current) }
        }
        return writers
    }

    /// Every client function that writes to one of planque's routine routes is one the check above scans for, so a new
    /// one (enrolment was missed once) can't go bare unseen.
    func testEveryClientWriteToARoutineRouteIsScanned() throws {
        let client = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/KIFF/PlanqueClient.swift")
        let writers = Self.routineWriters(try String(contentsOf: client, encoding: .utf8))
        XCTAssertTrue(writers.contains("approve") && writers.contains("enrol"), "the client's routine writers are found")
        XCTAssertEqual(writers.subtracting(Self.routine), [], "a routine route the check doesn't scan for")
    }

    /// The plant: a function writing to a routine route is found; a read, and a write to a route that isn't routine, are not.
    func testTheWriterCheckFindsARoutineRoute() {
        let client = """
            func enrol(deviceKey: Data) async throws -> Enrolment {
                return try await send("POST", "enrolment", body: body)
            }
            func channels(grantID: String) async throws -> [Channel] {
                let data = try await raw("GET", "grants/\\(escaped(grantID))/channels", body: nil)
            }
            func cancelSignIn(grantID: String) async throws {
                _ = try await raw("POST", "grants/\\(escaped(grantID))/sign-in/cancel", body: Data())
            }
            func giveKey(_ grant: Grant, key: String) async throws -> Grant {
                let data = try await raw("POST", "grants/\\(escaped(grant.id))/key", body: body)
            }
        """
        XCTAssertEqual(Self.routineWriters(client), ["enrol", "giveKey"])
        XCTAssertEqual(Self.routineWriters(client).subtracting(Self.routine.filter { $0 != "enrol" }), ["enrol"], "an unlisted writer is found")
    }

    /// The plant: a routine call with nothing around it is found; the same call in a window, or signed by the approval key,
    /// is not.
    func testTheCheckFindsACallWithTheDeviceKeyAlone() {
        let bare = """
            func somewhere() async throws {
                do {
                    _ = try await planque.setPicked(grantID: grant.id, picked: ids)
                }
            }
        """
        XCTAssertEqual(Self.unwindowed(bare, file: "Plant.swift").count, 1, "found")
        let inWindow = bare.replacingOccurrences(of: "_ = try await planque.setPicked(grantID: grant.id, picked: ids)",
                                                 with: "_ = try await routineInWindow { try await planque.setPicked(grantID: grant.id, picked: ids) }")
        XCTAssertEqual(Self.unwindowed(inWindow, file: "Plant.swift"), [], "in a window")
        for name in Self.routine where name != "setPicked" {
            XCTAssertEqual(Self.unwindowed("    func f() {\n        try await planque.\(name)(x)\n    }", file: "Plant.swift").count, 1, name)
        }
    }
}
