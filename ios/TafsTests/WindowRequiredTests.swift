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
                          "startRunWatch", "approveReask"]

    /// Functions whose every planque call runs inside a window or under the approval key, set by their caller: Coach's
    /// asked call (`useWindow`, else the approval key) and the connect step's confirm (only through `inWindow`).
    static let windowedScopes = ["func makeAskedCall(", "func connectedAfter(", "func confirmSignIn("]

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
    static let windowedSteps = ["connectedAfter", "confirmSignIn"]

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
        // The plant: the tools-and-Card approve's sign-in, called bare, is found; in a window, it isn't.
        let bare = "    private func approveToolsAndCard() async throws {\n        tools = try await connectedAfter(approved, grantID: g, tenant: t, gen: n)\n    }"
        XCTAssertEqual(Self.unwindowedSteps(bare, file: "Plant.swift").count, 1, "found")
        let wrapped = bare.replacingOccurrences(of: "try await connectedAfter(", with: "try await routineInWindow { try await self.connectedAfter(")
        XCTAssertEqual(Self.unwindowedSteps(wrapped, file: "Plant.swift"), [], "in a window")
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
