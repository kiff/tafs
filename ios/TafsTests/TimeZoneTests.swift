import XCTest
@testable import Tafs

/// The account's time zone, which ends a Card's day (kiff/tafs#96): shown from GET /v1/me
/// and set from Settings as a signed setup call.
@MainActor
final class TimeZoneTests: XCTestCase {
    override func tearDown() {
        AccountTime.use(nil)
        Keychain.delete(AppModel.tokenAccount)
        Keychain.delete(AppModel.tenantAccount)
        Keychain.delete(AppModel.keyedAccount)
        super.tearDown()
    }

    /// Two names for one fixed offset are the same time, so the phone never asks "Use GMT for times in tafs?" on an account on
    /// UTC (as Android's `sameTime`, tafs#1675). A zone with a summer time isn't GMT, and an unknown id is never the same.
    func testZonesThatKeepTheSameTimeAreNeverOffered() {
        XCTAssertTrue(AppModel.sameTime("UTC", "GMT"))
        XCTAssertTrue(AppModel.sameTime("UTC", "Etc/UTC"))
        XCTAssertTrue(AppModel.sameTime("Z", "UTC"))
        XCTAssertTrue(AppModel.sameTime("Etc/GMT", "GMT"))
        XCTAssertTrue(AppModel.sameTime("Europe/Paris", "Europe/Paris"))
        XCTAssertFalse(AppModel.sameTime("GMT", "Europe/London"), "London has a summer time")
        XCTAssertFalse(AppModel.sameTime("UTC", "Asia/Tokyo"))
        XCTAssertFalse(AppModel.sameTime("UTC", "Not/AZone"), "an unknown id")
        XCTAssertFalse(AppModel.sameTime("Etc/GMT-1", "UTC"), "another fixed offset")
        XCTAssertTrue(AppModel.sameTime("Etc/GMT-1", "Etc/GMT-1"))
        XCTAssertFalse(AppModel.sameTime("Asia/Tokyo", "Asia/Seoul"), "one offset today, but their rules can change")
        XCTAssertFalse(AppModel.sameTime("Asia/Tokyo", "Etc/GMT-9"), "only zones fixed by definition are joined")
        XCTAssertFalse(AppModel.sameTime("Asia/Kolkata", "Asia/Colombo"))
    }

    func testTheAccountSaysItsTimeZone() throws {
        let json = #"{"tenant_id":"t1","tenant_slug":"acme","email":"o@acme.test","time_zone":"Europe/Paris"}"#
        let account = try JSONDecoder().decode(KIFFClient.Account.self, from: Data(json.utf8))
        XCTAssertEqual(account.timeZone, "Europe/Paris")
        let older = try JSONDecoder().decode(KIFFClient.Account.self, from: Data(#"{"tenant_id":"t1","tenant_slug":"acme"}"#.utf8))
        XCTAssertNil(older.timeZone, "a KIFF that doesn't say: Settings shows UTC, its default")
    }

    /// A new account still on UTC takes this phone's zone with no question: the setup read sends
    /// it (`X-Time-Zone`), tafs cloud sets it in KIFF and answers `time_zone`, and no offer is
    /// asked. tafs cloud's answer without it, or an account with a zone already, asks as before.
    func testANewAccountTakesThePhonesZoneWithNoQuestion() async throws {
        // The phone's zone, whatever the runner's is: only a phone on UTC has nothing to send.
        let here = TimeZone.current.identifier
        try XCTSkipIf(here == "UTC", "this runner is on UTC")
        func signedIn(_ setup: String) async -> AppModel {
            StubProtocol.responses = [:]
            StubProtocol.sent = []
            let config = URLSessionConfiguration.ephemeral
            config.protocolClasses = [StubProtocol.self]
            let session = URLSession(configuration: config)
            let model = AppModel(signer: RecordingSigner(),
                                 kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
                                 cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session))
            StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
            StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
            StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
            StubProtocol.responses["GET /v1/me"] = (200, #"{"tenant_id":"t1","tenant_slug":"acme","time_zone":"UTC"}"#)
            StubProtocol.responses["GET /v1/setup"] = (200, setup)
            await model.useSession("kiff_dev_x", tenant: "t1")
            return model
        }
        let taken = await signedIn(#"{"setup":null,"tools":null,"time_zone":"\#(here)"}"#)
        let read = try XCTUnwrap(StubProtocol.sent.first { $0.url?.path == "/v1/setup" })
        XCTAssertEqual(read.value(forHTTPHeaderField: "X-Time-Zone"), here)
        XCTAssertEqual(taken.kiffAccount?.timeZone, here)
        XCTAssertNil(taken.timeZoneOffer, "no question")
        XCTAssertFalse(StubProtocol.sent.contains { $0.url?.path == "/v1/me/time-zone" }, "the phone sets nothing itself")

        let notTaken = await signedIn(#"{"setup":null,"tools":null}"#)
        if AppModel.sameTime(here, "UTC") {
            // A phone on GMT (as a CI runner may be) keeps the UTC account's time: nothing to switch, so nothing is asked.
            XCTAssertNil(notTaken.timeZoneOffer, "the same time as the account's: never asked")
        } else {
            XCTAssertEqual(notTaken.timeZoneOffer, here, "not set by tafs cloud (a member, say): asked as before")
        }
        let odd = await signedIn(#"{"setup":null,"tools":null,"time_zone":"Not/AZone"}"#)
        XCTAssertEqual(odd.kiffAccount?.timeZone, "UTC", "a zone the phone doesn't know isn't taken")
    }

    func testSettingsSetsThisDevicesTimeZoneSigned() async throws {
        StubProtocol.responses = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let signer = RecordingSigner()
        let model = AppModel(signer: signer,
                             kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
                             cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session))
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        StubProtocol.responses["GET /v1/me"] = (200, #"{"tenant_id":"t1","tenant_slug":"acme","time_zone":"UTC"}"#)
        await model.useSession("kiff_dev_x", tenant: "t1")

        let here = TimeZone.current.identifier
        StubProtocol.responses["PUT /v1/me/time-zone"] = (200, #"{"time_zone":"\#(here)"}"#)
        StubProtocol.responses["POST /v1/account/time-zone"] = (200, #"{"time_zone":"\#(here)","updated":1}"#)
        StubProtocol.thenRespond["PUT /v1/me/time-zone"] = ["GET /v1/me": (200, #"{"tenant_id":"t1","tenant_slug":"acme","time_zone":"\#(here)"}"#)]
        let unlocksBefore = signer.signed.count // signing in signs too
        await model.setAccountTimeZone(here)

        let put = try XCTUnwrap(StubProtocol.sent.last { $0.httpMethod == "PUT" })
        XCTAssertEqual(try JSONDecoder().decode([String: String].self, from: try XCTUnwrap(put.httpBody)), ["time_zone": here])
        let header = try XCTUnwrap(put.value(forHTTPHeaderField: "KIFF-Device-Signature"), "a signed setup call, as KIFF asks of a phone")
        XCTAssertTrue(header.hasPrefix("t="), header)
        // One unlock (sign), whose confirmation then signs KIFF's request (signConfirmed): the
        // signer records both, in that order.
        let during = Array(signer.signed.dropFirst(unlocksBefore))
        XCTAssertEqual(during.count, 2, "\(during)")
        XCTAssertTrue(during.first?.hasPrefix("tafs.time-zone.v1|t1|") ?? false, "the unlock: \(during)")
        XCTAssertTrue(during.last?.hasPrefix("kiff.request.v1") ?? false, "KIFF's request message: \(during)")
        XCTAssertEqual(model.kiffAccount?.timeZone, here, "read again from KIFF")
        XCTAssertNil(model.timeZoneError)
        XCTAssertEqual(StubProtocol.sent.filter { $0.url?.path == "/v1/account/time-zone" && $0.httpMethod == "POST" }.count, 1)

        StubProtocol.responses["PUT /v1/me/time-zone"] = (403, #"{"error":"only the account's owner or an admin can change its time zone"}"#)
        await model.useThisDevicesTimeZone()
        XCTAssertNotNil(model.timeZoneError, "KIFF decides who may")
    }

    /// Every time the app shows is in the account's zone, whatever this device's is
    /// (kiff/tafs#211, 6.11): a hold's deadline, a chat's times, the Record's days.
    func testTimesShowInTheAccountsZone() {
        // Far from today, so the Record's day reads as a weekday, never Today or Yesterday.
        let at = Date(timeIntervalSince1970: 1_737_084_600) // 2025-01-17T03:30:00Z, a Friday in UTC
        AccountTime.use("America/New_York")
        XCTAssertEqual(at.shortTime(twentyFour: true), "22:30")
        XCTAssertEqual(AccountTime.calendar.component(.day, from: at), 16, "the day before, in New York")
        XCTAssertTrue(RecordView.dayTitle(at).hasPrefix("Thursday"), RecordView.dayTitle(at))
        AccountTime.use("Asia/Tokyo")
        XCTAssertEqual(at.shortTime(twentyFour: true), "12:30")
        XCTAssertEqual(AccountTime.calendar.component(.day, from: at), 17)
        XCTAssertTrue(RecordView.dayTitle(at).hasPrefix("Friday"), RecordView.dayTitle(at))
        AccountTime.use("Not/AZone")
        XCTAssertEqual(at.shortTime(twentyFour: true), "03:30", "a zone this device doesn't know is UTC, KIFF's default")
        AccountTime.use(nil)
        XCTAssertEqual(AccountTime.zone, TimeZone.current, "no account: this device's")
    }

    /// Every time of day follows the device's 12- or 24-hour setting, as the chat's stamps do (kiff/tafs#2195): the
    /// decision line, "next run at" and "halted since" never read "23:22" beside a chat's "11:21 PM".
    func testEveryTimeOfDayFollowsTheDevicesClockAsTheChatDoes() {
        let at = Date(timeIntervalSince1970: 1_737_084_600) // 03:30 UTC
        AccountTime.use("America/New_York")
        defer { AccountTime.use(nil) }
        XCTAssertEqual(at.shortTime(twentyFour: true), ChatTime.time(at, zone: AccountTime.zone, twentyFour: true))
        XCTAssertEqual(at.shortTime(twentyFour: false), ChatTime.time(at, zone: AccountTime.zone, twentyFour: false))
        XCTAssertEqual(at.shortTime, ChatTime.time(at, zone: AccountTime.zone), "the device's own setting, as the chat")
        XCTAssertNotEqual(at.shortTime(twentyFour: false), at.shortTime(twentyFour: true))
        XCTAssertTrue(at.shortTime(twentyFour: false).contains("10:30"), at.shortTime(twentyFour: false))
        let zone = TimeZone(identifier: "America/New_York")!
        XCTAssertTrue(HoldNotification.time(at, in: zone, now: at, twentyFour: false).hasPrefix(ChatTime.time(at, zone: zone, twentyFour: false)))
        XCTAssertTrue(HoldNotification.time(at, in: zone, now: at, twentyFour: true).hasPrefix("22:30"))
    }

    /// When the account's clock isn't this device's, a hold's deadline and the Record's
    /// times name the zone; when the clocks agree, nothing is added.
    func testATimeNamesTheZoneOnlyWhenItIsntThisDevicesClock() {
        let at = Date(timeIntervalSince1970: 1_737_084_600)
        AccountTime.use(TimeZone.current.identifier)
        XCTAssertEqual(AccountTime.label(at: at), "")
        XCTAssertEqual(at.zonedShortTime, at.shortTime)
        let elsewhere = TimeZone.current.secondsFromGMT(for: at) == 9 * 3600 ? "America/New_York" : "Asia/Tokyo"
        AccountTime.use(elsewhere)
        let label = AccountTime.label(at: at)
        XCTAssertFalse(label.isEmpty)
        XCTAssertEqual(at.zonedShortTime, at.shortTime + label)
        XCTAssertTrue(at.zonedShown(date: .abbreviated, time: .standard).hasSuffix(label))
    }

    /// The account's zone is the one in use once KIFF says it, and the device's again
    /// once signed out.
    func testSigningInUsesTheAccountsZone() async throws {
        StubProtocol.responses = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let model = AppModel(signer: RecordingSigner(),
                             kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
                             cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session))
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        StubProtocol.responses["GET /v1/me"] = (200, #"{"tenant_id":"t1","tenant_slug":"acme","time_zone":"Asia/Tokyo"}"#)
        await model.useSession("kiff_dev_x", tenant: "t1")
        XCTAssertEqual(AccountTime.zone.identifier, "Asia/Tokyo")
        await model.signOut()
        XCTAssertEqual(AccountTime.zone, TimeZone.current)
    }

}
