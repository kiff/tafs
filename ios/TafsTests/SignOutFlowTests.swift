import XCTest
@testable import Tafs

/// The shared sign-out flow (`contracts/flows/sign-out.json`), each case run through the iPhone's and iPad's own
/// `AppModel.signOut` against stubbed answers: this device's alerts at tafs cloud (`DELETE /v1/push/{token}`), then KIFF's
/// answer to the sign-out (`POST /v1/auth/device/logout`).
@MainActor
final class SignOutFlowTests: XCTestCase {
    private let token = Data([0xab, 0x01, 0xff])
    private let logout = "POST /v1/auth/device/logout"
    private let takeBack = "DELETE /v1/push/ab01ff"

    override func tearDown() {
        Keychain.delete(AppModel.tokenAccount)
        Keychain.delete(AppModel.tenantAccount)
        Keychain.delete(AppModel.alertHandoffAccount)
        UserDefaults.standard.removeObject(forKey: "alerts.enabled|t1")
        super.tearDown()
    }

    private func cases() throws -> [[String: Any]] {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("contracts/flows/sign-out.json")
        let root = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any]
        return try XCTUnwrap(root?["cases"] as? [[String: Any]], "sign-out.json has no cases")
    }

    /// Signed in on tafs cloud and KIFF; with alerts on, this phone's push token registered first.
    private func signedIn(alerts: Bool) async -> AppModel {
        UserDefaults.standard.removeObject(forKey: "alerts.enabled|t1")
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.dropped = [:]
        StubProtocol.sent = []
        Keychain.delete(AppModel.alertHandoffAccount)
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let model = AppModel(signer: StubSigner(),
                             kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, gatewayURL: URL(string: "https://mcp.test")!,
                                              token: "kiff_dev_x", session: session),
                             cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: session))
        model.servesWatch = { false }
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        StubProtocol.responses["GET /v1/push"] = (200, #"{"enabled":true,"sound":true,"kinds":[],"answering":{"title":"Answered tafs","tafs":[]}}"#)
        StubProtocol.responses["POST /v1/push"] = (200, #"{"device":true,"answers":true,"alerts":true}"#)
        await model.useSession("kiff_dev_x", tenant: "t1")
        if alerts { await model.pushTokenArrived(token) }
        return model
    }

    private func count(_ key: String) -> Int {
        StubProtocol.sent.filter { "\($0.httpMethod ?? "") \($0.url?.path ?? "")" == key }.count
    }

    func testEachCaseOfTheSharedSignOutFlow() async throws {
        let all = try cases()
        XCTAssertFalse(all.isEmpty)
        for c in all {
            let id = c["id"] as? String ?? "?"
            let given = try XCTUnwrap(c["given"] as? [String: Any], "\(id): given")
            let expect = try XCTUnwrap(c["expect"] as? [String: Any], "\(id): expect")
            let alerts = given["alerts"] as? String ?? "none"
            let model = await signedIn(alerts: alerts != "none")
            XCTAssertEqual(model.mode, .kiff, "\(id): signed in first")

            switch alerts {
            case "taken_back": StubProtocol.responses[takeBack] = (200, #"{"removed":true}"#)
            case "not_taken_back": StubProtocol.responses[takeBack] = (503, #"{"error":"down"}"#)
            default: break
            }
            switch c["kiff"] {
            case let status as Int: StubProtocol.responses[logout] = (status, status < 300 ? "{}" : #"{"error":"no"}"#)
            case let word as String where word == "offline":
                StubProtocol.dropped[logout] = Array(repeating: .notConnectedToInternet, count: 8)
            default: break
            }
            let registered = count("POST /v1/push")

            let out = await model.signOut(anyway: given["anyway"] as? Bool ?? false)

            let signedOut = try XCTUnwrap(expect["signed_out"] as? Bool, "\(id): signed_out")
            XCTAssertEqual(out, signedOut, id)
            XCTAssertEqual(model.mode == .signedOut, signedOut, "\(id): the session is forgotten exactly when signed out")
            XCTAssertEqual(count(logout) > 0, expect["kiff_asked"] as? Bool, "\(id): KIFF asked")
            if expect["says_why"] as? Bool == true {
                XCTAssertNotNil(model.signOutError, "\(id): says why it's still signed in")
            }
            if let asks = expect["asks"] as? [String] {
                XCTAssertEqual(asks, ["try_again", "sign_out_anyway"], "\(id): the choices the flow names")
                XCTAssertNotNil(model.alertsStillOn, "\(id): asks Try again or Sign out anyway")
                XCTAssertNil(model.signOutError, "\(id): stopped before KIFF, so no KIFF reason")
            } else {
                XCTAssertNil(model.alertsStillOn, "\(id): nothing to ask")
            }
            XCTAssertEqual(count("POST /v1/push") > registered, expect["alerts_registered_again"] as? Bool ?? false,
                           "\(id): alerts registered again")
        }
    }
}
