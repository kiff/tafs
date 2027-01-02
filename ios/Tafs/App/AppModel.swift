import CryptoKit
import Foundation
import Network
import SwiftUI
import UserNotifications

/// The app's state: the tafs, what waits for the owner, and the record.
///
/// Two modes:
/// - **Sample**: sample tafs on this phone, with the Card checked here (`CardCheck`).
/// - **KIFF**: signed in with KIFF; Cards come from `/v1/me/mandates`, held calls
///   from `/v1/me/card-exceptions`, and KIFF decides every action.
@MainActor
final class AppModel: ObservableObject {
    @Published private(set) var phoneAlerts: TafsCloud.PhoneAlerts?
    @Published private(set) var phoneAlertsBusy = false
    @Published private(set) var phoneAlertsError: String?
    @Published private(set) var timeZones: [TafsCloud.TimeZoneChoice] = []
    private var timeZoneQuery = ""
    @Published private(set) var tafSetups: [UUID: TafsCloud.SetupView] = [:]
    @Published private(set) var tafSetupErrors: [UUID: String] = [:]
    @Published private(set) var activityPages: [String: SourcePages<TafsCloud.ActivityPage>] = [:]
    @Published private(set) var runPages: [String: SourcePages<TafsCloud.RunsPage>] = [:]
    /// The Record's search box words, as tafs cloud says them; nil until read.
    @Published private(set) var recordHint: String?
    /// The Record searched across the person's tafs; nil while nothing is searched.
    @Published private(set) var recordSearch: RecordSearch?
    /// The case open from a search: every call about the same thing, oldest first.
    @Published private(set) var recordCase: TafsCloud.RecordCase?
    /// Why the case couldn't be read, in words.
    @Published private(set) var recordCaseError: String?
    @Published private(set) var cardUnitExceptions: [TafsCloud.CardUnitException] = []
    /// The steps tafs handed the person, oldest first, as tafs cloud lists them on Home (docs/api.md
    /// › Your step), less those this phone just answered.
    @Published private(set) var yourSteps: [TafsCloud.YourStep] = []
    /// The saved sign-ins that need the person, soon or stopped, as Home lists them (docs/api.md, "Needs you, and the run
    /// that waits"), less those put off or skipped here while tafs cloud answers.
    @Published var signInNeeds: [SignInNeed] = []
    /// Home's one order of what waits (`needs_you_order`); nil while Home leaves it out, and Needs you keeps its own order.
    @Published private(set) var needsYouOrder: [NeedsYouRef]?
    /// Apps whose sign-in ended, for a taf this person manages, as Home lists them (`reconnects`): the brief's "Sign in
    /// again", with its row in Needs you.
    @Published var reconnects: [Reconnect] = []
    /// Questions that ran out (`ran_out` on Home), of the last week: none from a tafs cloud before them.
    @Published private(set) var ranOut: [RanOut] = []
    /// tafs cloud couldn't read them (`ran_out_unread`): never the same as none.
    @Published private(set) var ranOutUnread = false
    /// A press on a question that ran out that didn't go through, by its id, in the app's words.
    @Published private(set) var ranOutErrors: [String: String] = [:]
    /// What tafs cloud said of one that was over already (answered elsewhere, or a week old), above the rest, till the next press.
    @Published private(set) var ranOutNote: String?
    /// planque's live sign-in view, open now (Sign in again); nil when none is.
    @Published var siteSignInView: SiteSignInView?
    /// What went wrong on a sign-in item or row, by its id, in words: a view planque didn't give, a Later or a Skip refused.
    @Published var signInProblem: [String: String] = [:]
    /// A connection tafs cloud offered as unused and found in use at the tap, by grant: tafs cloud's words for why.
    @Published var unusedRefused: [String: String] = [:]
    /// Coach's chats waiting on the owner, as Home lists them (docs/api.md › Coach waiting).
    @Published private(set) var coachWaitingListed: [TafsCloud.CoachWaiting] = []
    /// The runs waiting on their taf's question, as Home lists them (`replies_waiting`): each opens its taf's chat.
    @Published private(set) var repliesWaiting: [TafsCloud.ReplyWaiting] = []
    /// Coach's waiting chats as Needs you draws them: Home's, less the chat open in Coach now (the
    /// person is in it), and less those being set aside, so a swipe that took never springs back
    /// while tafs cloud answers (as Android 94 does). Neither shows as a row nor counts; a refusal
    /// brings the row back.
    var coachWaiting: [TafsCloud.CoachWaiting] {
        let open = coachChatOnScreen
        return coachWaitingListed.filter { $0.session != open && !settingAside.contains($0.session) }
    }
    /// The Coach chat open on screen: Coach is open, on a chat that has a session; nil otherwise.
    var coachChatOnScreen: String? {
        guard coachOpen else { return nil }
        return setupChat ?? (setupFresh ? nil : setupThread.session)
    }
    /// Of Home's waiting chats, those Needs you leaves out: open on screen, or being set aside.
    private var coachWaitingHidden: Int { coachWaitingListed.count - coachWaiting.count }
    /// Home's "Set all aside" (`coach_waiting_clear`), as tafs cloud sent it; nil when it sent none.
    @Published private(set) var coachWaitingClear: TafsCloud.CoachWaitingClear?
    /// The Coach chats being set aside now: one call per chat at a time, so a swipe that fires
    /// again, or a second tap, sends nothing until tafs cloud answers (Android 86 sent 11 in 3 s).
    @Published private(set) var settingAside: Set<String> = []
    /// Held replies being set aside from Needs you, by run: one call each until tafs cloud answers.
    @Published private(set) var settingReplyAside: Set<String> = []
    /// The Coach chats set aside on this phone: Coach never opens one by itself again, so a new
    /// job never goes on in an ended session. Kept in memory only (docs/data.md).
    private var setAsideChats: Set<String> = []
    /// Steps answered here and accepted by KIFF that Home may still list until the run hears the
    /// answer: kept out of Needs you and its count, and forgotten once Home stops listing them.
    private var answeredSteps: Set<String> = []
    /// Steps whose answer is being signed or sent, so a second tap sends nothing.
    @Published private(set) var answeringSteps: Set<String> = []
    /// A step opened from its notification: Needs you brings it into view and clears this.
    @Published var requestedStep: String?
    /// Home's count of what waits for the person, from tafs cloud (kiff/tafs#469 item 1).
    @Published private(set) var homeNeedsYou: TafsCloud.NeedsYou?
    /// Home's line as tafs cloud counted it, in its words; nil when it sent none.
    @Published private(set) var homeHeadline: String?
    /// Of tafs cloud's count, the steps answered here that it still counts.
    private var answeredStillCounted = 0

    /// What waits for the person: tafs cloud's count, or, when it sent none, the app's own
    /// count of held calls, currency requests, steps and "Did this happen?" calls.
    var needsYouCount: Int {
        homeNeedsYou.map { max(0, $0.count - answeredStillCounted - coachWaitingHidden) }
            ?? held.count + cardUnitExceptions.count + yourSteps.count + unproven.count + coachWaiting.count + repliesWaiting.count
    }

    /// Home's line under the working count, in tafs cloud's words when it sent them.
    var needsYouWords: String {
        if answeredStillCounted == 0, coachWaitingHidden == 0, let words = homeNeedsYou?.words { return words }
        let n = needsYouCount
        guard n == 0 else { return Words.NeedsYou.count(count: n) }
        return heldRead.words ?? Words.NeedsYou.nothing
    }
    @Published private(set) var dismissingCardUnits: Set<String> = []
    private var presentationGeneration = 0

    private var alertsEnabledKey: String { "alerts.enabled|\(kiffTenant ?? "")" }
    private var alertKindsKey: String { "alerts.kinds|\(kiffTenant ?? "")" }
    private var savedAlertKinds: [String: Bool]? { UserDefaults.standard.dictionary(forKey: alertKindsKey) as? [String: Bool] }

    func loadPhoneAlerts() async {
        guard mode == .kiff, let token = pushToken else { return }
        let gen = accountGeneration
        do {
            let choices = try await cloud.phoneAlerts(token)
            guard gen == accountGeneration else { return }
            phoneAlerts = choices; alertsReady = choices.enabled; phoneAlertsError = nil
        } catch { if gen == accountGeneration { phoneAlertsError = error.localizedDescription } }
    }
    func turnOffAlerts() async {
        guard !phoneAlertsBusy, let token = pushToken else { return }
        let gen = accountGeneration
        phoneAlertsBusy = true
        defer { if gen == accountGeneration { phoneAlertsBusy = false } }
        do {
            try await cloud.unregisterPhone(token, environment: Self.pushEnvironment)
            guard gen == accountGeneration else { return }
            UserDefaults.standard.set(false, forKey: alertsEnabledKey)
            alertsReady = false
            phoneAlerts = nil
            // Alerts off, a watch still served: it keeps its silent pushes, with no alert.
            await registerBackgroundOnly(token, gen: gen)
            await loadPhoneAlerts()
        } catch { if gen == accountGeneration { phoneAlertsError = error.localizedDescription } }
    }
    func setAlertKind(_ id: String, enabled: Bool) async {
        guard !phoneAlertsBusy, phoneAlerts?.enabled == true, let token = pushToken, let choices = phoneAlerts?.kinds, choices.contains(where: { $0.id == id }) else { return }
        let gen = accountGeneration
        phoneAlertsBusy = true
        defer { if gen == accountGeneration { phoneAlertsBusy = false } }
        var kinds = Dictionary(uniqueKeysWithValues: choices.map { ($0.id, $0.enabled) })
        kinds[id] = enabled
        do {
            _ = try await cloud.registerPush(deviceToken: token, environment: Self.pushEnvironment, sound: alertSound, kinds: kinds)
            guard gen == accountGeneration else { return }
            UserDefaults.standard.set(kinds, forKey: alertKindsKey)
            await loadPhoneAlerts()
        } catch { if gen == accountGeneration { phoneAlertsError = error.localizedDescription } }
    }
    func loadTimeZones(_ query: String) async {
        timeZoneQuery = query
        let gen = accountGeneration
        do {
            let choices = try await cloud.timeZones(query)
            if gen == accountGeneration && timeZoneQuery == query { timeZones = choices }
        } catch { if gen == accountGeneration { timeZoneError = error.localizedDescription } }
    }
    func loadTafSetup(_ id: UUID, connectedAgain: String? = nil) async {
        // Browser batch 2's setup over the sample, for its screenshots: a taf with a cloud browser connection.
        if mode == .sample, Screenshots.browser, let view = SampleScreens.browserSetup { tafSetups[id] = view; tafSetupErrors[id] = nil; return }
        guard let taf = cloudTaf(for: id) else { return }
        let gen = accountGeneration, presentation = presentationGeneration
        do {
            let signer = self.signer
            planque.tenant = kiffTenant
            let proof = try? await planque.grantsReadProof(signedBy: { try signer.signConfirmed($0) })
            let view = try await cloud.setupView(taf.id, proof: proof, connectedAgain: connectedAgain)
            guard gen == accountGeneration, presentation == presentationGeneration else { return }
            tafSetups[id] = view; tafSetupErrors[id] = nil
        } catch { if gen == accountGeneration, presentation == presentationGeneration { tafSetupErrors[id] = error.localizedDescription } }
    }
    func activityKey(_ id: UUID, _ filter: String, _ selection: String = "") -> String { "\(id):\(filter):\(selection)" }
    func loadActivityPage(_ id: UUID, filter: String, more: Bool = false, selection: String = "") async {
        guard let taf = cloudTaf(for: id) else { return }
        let key = activityKey(id, filter, selection)
        var cache = activityPages[key] ?? SourcePages()
        guard !cache.loading else {
            if more { cache.moreWhenReady = true; activityPages[key] = cache }
            return
        }
        let cursor = more ? cache.pages.last?.next_cursor : nil
        if more && cursor == nil { return }
        let gen = accountGeneration, presentation = presentationGeneration
        cache.loading = true; cache.moreWhenReady = false; cache.error = nil; activityPages[key] = cache
        do {
            let (page, tag) = try await cloud.activityPage(taf.id, filter: filter, cursor: cursor, etag: more ? nil : cache.etag, selection: selection)
            guard gen == accountGeneration, presentation == presentationGeneration else { return }
            if let page { cache.pages = more ? cache.pages + [page] : [page] }
            if !more { cache.etag = tag }
            let follow = activityPages[key]?.moreWhenReady == true
            cache.loading = false; cache.moreWhenReady = false; activityPages[key] = cache
            if follow { await loadActivityPage(id, filter: filter, more: true, selection: selection) }
        } catch {
            guard gen == accountGeneration, presentation == presentationGeneration else { return }
            cache.loading = false
            if more, let e = error as? TafsCloud.CloudError, e.status == 409 {
                activityPages[key] = SourcePages()
                await loadActivityPage(id, filter: filter, selection: selection)
            } else { cache.error = error.localizedDescription; activityPages[key] = cache }
        }
    }
    func runKey(_ id: UUID, _ all: Bool) -> String { "\(id):\(all)" }
    func loadRunPage(_ id: UUID, all: Bool = false, more: Bool = false) async {
        guard let taf = cloudTaf(for: id) else { return }
        let key = runKey(id, all)
        var cache = runPages[key] ?? SourcePages()
        guard !cache.loading else {
            if more { cache.moreWhenReady = true; runPages[key] = cache }
            return
        }
        let cursor = more ? cache.pages.last?.next_cursor : nil
        if more && cursor == nil { return }
        let gen = accountGeneration, presentation = presentationGeneration
        cache.loading = true; cache.moreWhenReady = false; cache.error = nil; runPages[key] = cache
        do {
            let (page, tag) = try await cloud.runsPage(taf.id, cursor: cursor, etag: more ? nil : cache.etag, limit: all ? 20 : 3)
            guard gen == accountGeneration, presentation == presentationGeneration else { return }
            if let page { cache.pages = more ? cache.pages + [page] : [page] }
            if !more { cache.etag = tag }
        } catch { cache.error = error.localizedDescription }
        guard gen == accountGeneration, presentation == presentationGeneration else { return }
        let follow = cache.error == nil && runPages[key]?.moreWhenReady == true
        cache.loading = false; cache.moreWhenReady = false; runPages[key] = cache
        if follow { await loadRunPage(id, all: all, more: true) }
    }
    func loadAllMemory(_ id: UUID) async {
        guard let taf = cloudTaf(for: id) else { return }
        let gen = accountGeneration
        do {
            let notes = try await cloud.memory(taf.id, all: true)
            if gen == accountGeneration { memories[id] = notes; memoryErrors[id] = nil }
        } catch { if gen == accountGeneration { memoryErrors[id] = error.localizedDescription } }
    }

    enum Mode: String, Codable { case signedOut, sample, kiff }

    @Published private(set) var mode: Mode = .signedOut
    /// Whether this device can approve (kiff/tafs#423), one value for every approval's button,
    /// notice and disabled state: Check again anywhere updates them all at once. Read again
    /// when the app comes back.
    @Published private(set) var approvalReadiness: ApprovalReadiness = ApprovalReadiness.current()
    /// How readiness is read: this device's, or a test's.
    var readApprovalReadiness: () -> ApprovalReadiness = { ApprovalReadiness.current() }
    @Published private(set) var tafs: [Taf] = []
    /// The account's other agents with Cards, the ones tafs doesn't run (made through KIFF's
    /// API): listed apart, never counted as working.
    @Published private(set) var otherAgents: [Taf] = []
    /// The tafs whose setup stopped partway, listed among the tafs (`setting_up`).
    @Published private(set) var settingUp: [Taf] = []
    /// The Cards tafs cloud said were still in force when a Discard was refused (409
    /// `cards_in_force`), by agent: the next Discard revokes them too, so it never fails the
    /// same way twice.
    private var discardCardsLeft: [String: [String]] = [:]
    @Published private(set) var held: [HeldCall] = []
    /// How many held calls KIFF listed that this app couldn't read: they still wait, and Needs you says so
    /// (`needs_you.held_unread`) without showing them.
    @Published private(set) var heldUnread = 0
    /// How far this account's held calls, and its Record, are read: an empty list says "nothing" only once it was. The
    /// remembered tafs come with neither, so a list that's shown (`listLoaded`) doesn't say it.
    @Published private var heldReadState = ListRead.reading
    @Published private var recordReadState = ListRead.reading
    var heldRead: ListRead { mode == .kiff ? heldReadState : .read }
    var recordRead: ListRead { mode == .kiff ? recordReadState : .read }
    /// The last read of the asks computers sent this phone (`GET /v1/me/asks?for=me`) failed: Needs you says so, with Try
    /// again, and never draws an old list as if it were read. A read that answers clears it; a sign-out leaves nothing.
    @Published private(set) var asksUnread = false
    @Published private(set) var record: [RecordEntry] = []
    @Published private(set) var refreshing = false
    /// The tafs tafs cloud runs for this account, by the KIFF agent they act as.
    @Published private(set) var cloudTafs: [String: TafsCloud.CloudTaf] = [:]
    @Published var lastError: String? {
        // The app's recent errors, in its own words, for a drive's diagnostics (docs/drive.md).
        didSet {
            lastErrorFrom = nil
            if let lastError, lastError != oldValue {
                DriveDiagnostics.shared.error(lastError)
                // Something refused or failed, said to the person: a warning tick (Haptics).
                Haptics.warning()
            }
        }
    }
    /// What the last error came from, when a screen shows only its own: set with `fail`,
    /// cleared by any other error, so no screen reads an error's words to know whose it is.
    enum ErrorFrom { case disconnect, knob }
    @Published private(set) var lastErrorFrom: ErrorFrom?

    func fail(_ words: String, from: ErrorFrom) {
        lastError = words
        lastErrorFrom = from
    }

    let ownerName: String
    /// Speaking a message instead of typing it, in any chat (kiff/tafs#208): one at a time.
    let dictation = Dictation()
    let kiff: KIFFClient
    let cloud: TafsCloud
    /// Talking to a taf (docs/voice.md): Talk, consent A and the call, beside the model as Dictation is. Its calls go to
    /// tafs cloud with tafs cloud's id for the taf (`cloudTaf(for:)`), never the KIFF agent.
    lazy var voice: VoiceCalls = {
        let voice = VoiceCalls(cloud: { [unowned self] in self.cloud })
        // A call that ends reads its taf's chat again at once: what was said in it is there (docs/voice.md).
        voice.onEnded = { [weak self] cloudID in self?.callEnded(cloudID: cloudID) }
        voice.onSent = { [weak self] cloudID in self?.callEnded(cloudID: cloudID) }
        return voice
    }()

    /// A call with the taf behind `cloudID` is over: its chat is read again now, not at the next read.
    func callEnded(cloudID: String) {
        guard mode == .kiff, let tafID = tafID(cloud: cloudID) else { return }
        Task { await loadChat(tafID) }
    }
    /// planque, which keeps each taf's vendor sign-ins (kiff/planque, #51).
    let planque: PlanqueClient
    /// The vendor's sign-in page, opened for a connection the owner approved.
    private let vendorSignIn: VendorSigningIn
    private let passkeyMaker: PasskeyMaking
    /// The KIFF account this phone signed in to; part of every signed answer.
    var kiffTenant: String?
    /// The KIFF account signed in to, as KIFF says (kiff/tafs#73): what Settings shows.
    @Published private(set) var kiffAccount: KIFFClient.Account? {
        // Every time the app shows is in the account's time zone (kiff/tafs#211, 6.11).
        didSet { AccountTime.use(kiffAccount.map { $0.timeZone ?? "UTC" }) }
    }
    /// Why the account's time zone didn't change, when it didn't.
    @Published private(set) var timeZoneError: String?
    /// The calendar (kiff/tafs#534): what it shows, kept here so a rotation or a new layout keeps
    /// it; and the last read, for the selected month's grid.
    @Published var calendarState: CalendarState?
    @Published private(set) var calendarRead: TafsCloud.CalendarRead?
    @Published private(set) var calendarError: String?
    /// KIFF's usage read, once read: what the store sells (`store`), who bills the plan, and
    /// members' requests. The balance and every line about it are tafs cloud's (`balance`).
    @Published private(set) var usage: KIFFClient.Usage?
    /// What KIFF sells this account on the App Store (`GET /v1/offering?channel=apple`): the plan cards, the only plan
    /// screen there is. Read with Plan & usage, for the App Store account's country. Nil until first read for this account;
    /// a read that fails keeps the last one read for it (`offeringError` says why), so a refresh never takes the cards away.
    @Published private(set) var offering: Offering?
    /// Why the last offering read failed, in KIFF's words; nil once one works.
    @Published private(set) var offeringError: String?
    /// The App Store account's country for the offering's read (`StorefrontCountry`); a test's own in the tests.
    var storefrontCountry: () async -> String? = { await StorefrontCountry.current() }
    /// Why KIFF's usage read failed.
    @Published private(set) var usageError: String?
    /// The account's balance now, from tafs cloud (pricing phase 2): Plan & usage, Settings'
    /// Plan card and Home. Nil until read, or from a tafs cloud without the read (404).
    @Published private(set) var balance: TafsCloud.Balance?
    /// Why the balance couldn't be read, in tafs cloud's words when it gives them.
    @Published private(set) var balanceError: String?
    /// A raise went through but the balance couldn't be read after it: what `balance` says
    /// is from before, so no other raise is offered until it's read.
    @Published private(set) var balanceStale = false
    /// A raise is under way, from the tap until it's over: a second tap starts nothing.
    @Published private(set) var raising = false
    /// The account's groups, its people and what KIFF says this person may do with each taf,
    /// once read: the app shows what KIFF says and decides nothing itself.
    @Published private(set) var groups: [KIFFClient.Group] = []
    @Published private(set) var people: [KIFFClient.Person] = []
    @Published private(set) var access: [String: KIFFClient.Access] = [:]
    /// Why they couldn't be read, or a change didn't go through.
    @Published private(set) var peopleError: String?
    /// Buying Solo and packs of credits through the App Store.
    let purchases: Purchases
    /// What happened to the last purchase, request, raise or answer, when there's something to say.
    @Published private(set) var planMessage: String?
    /// After a plan bought in Choose a plan (design/purchase-confirm-mockup, frames 2 and 3, as Android's): nil while none
    /// is shown. Choose a plan shows it in its place, and Done closes both; it opens nothing else.
    @Published private(set) var purchaseConfirm: PurchaseConfirm?
    /// How many of `confirmWaits`' reads the confirmation shown has had: a wait started again goes on from there.
    private var confirmReads = 0
    /// The waits between KIFF's offering reads while a confirmation waits, backing off, under a minute in all (Android's
    /// `CONFIRM_WAITS_MS`). Tests set none.
    var confirmWaits: [UInt64] = [2, 3, 5, 8, 13, 21].map { $0 * 1_000_000_000 }
    /// The credits the tafs used, read only from tafs cloud (pricing phase 1): this period and
    /// the one before, each nil until read or where tafs cloud has no such read.
    @Published private(set) var credits: TafsCloud.Credits?
    @Published private(set) var previousCredits: TafsCloud.Credits?
    /// One taf's credits and runs, by its tafs cloud id and period (`CreditsKey`).
    @Published private(set) var tafCredits: [CreditsKey: TafsCloud.TafCredits] = [:]
    struct CreditsKey: Hashable { let taf: String; let previous: Bool }
    /// Why a credits read failed, in tafs cloud's words when it gives them (a 503 when KIFF
    /// can't be read): this period's, the one before's, and a taf's runs, by key.
    @Published private(set) var creditsError: String?
    @Published private(set) var previousCreditsError: String?
    @Published private(set) var tafCreditsError: [CreditsKey: String] = [:]

    /// Sets the account's time zone to this device's, so a Card's day ends at the owner's
    /// midnight (kiff/tafs#96): a signed setup call, which KIFF takes from
    /// the account's owner or an admin. The account is read again after.
    /// The device's time zone, offered once when the account's differs (kiff/tafs#206 6.11):
    /// "Use Europe/Paris for times in tafs?". Never changed without the owner: "Not now" is
    /// remembered for that zone and account, and a new zone asks again.
    @Published private(set) var timeZoneOffer: String?

    /// tafs cloud set the account's zone from this phone's (`time_zone` on `GET /v1/setup`): the
    /// account reads it, and nothing is asked.
    private func tookTimeZone(_ zone: String?) {
        guard let zone, var account = kiffAccount else { return }
        account.timeZone = zone
        kiffAccount = account
        if timeZoneOffer == zone || TimeZone.current.identifier == zone { timeZoneOffer = nil }
    }

    private func offerTimeZone(_ account: KIFFClient.Account) {
        let device = TimeZone.current.identifier
        guard !Self.sameTime(account.timeZone ?? "UTC", device) else { timeZoneOffer = nil; return }
        guard remembered?.string(forKey: declinedZoneKey) != device else { return }
        timeZoneOffer = device
    }

    /// Whether two zones always keep the same time, so switching between them changes nothing: the same id, or two names for
    /// one offset that is fixed by definition (GMT, UTC, Etc/UTC, Z, the `Etc/GMT±n` zones). A zone that merely keeps one
    /// offset today (Asia/Tokyo and Asia/Seoul) is never joined, since its rules can change; nor is a zone with a summer time
    /// (Europe/London isn't GMT), or an unknown id. As Android's `sameTime`, whose `ZoneId.normalized()` joins only these.
    nonisolated static func sameTime(_ a: String, _ b: String) -> Bool {
        if a == b { return true }
        guard let x = fixedByDefinition(a), let y = fixedByDefinition(b) else { return false }
        return x == y
    }

    /// The offset of a zone that is fixed by definition, in seconds; nil for any other.
    nonisolated static func fixedByDefinition(_ id: String) -> Int? {
        if id == "Z" { return 0 }
        guard ["UTC", "GMT", "UCT", "Universal", "Zulu", "Greenwich"].contains(id) || id.hasPrefix("Etc/"),
              let zone = TimeZone(identifier: id) else { return nil }
        return zone.secondsFromGMT()
    }

    /// The owner's answer to the time zone offer: yes sets it (one Face ID), no is remembered.
    func answerTimeZoneOffer(use: Bool) async {
        guard let zone = timeZoneOffer else { return }
        timeZoneOffer = nil
        if use { await useThisDevicesTimeZone() } else { remembered?.set(zone, forKey: declinedZoneKey) }
    }

    private var declinedZoneKey: String { "tafs.timeZone.declined|\(kiffTenant ?? "")" }

    func useThisDevicesTimeZone() async { await setAccountTimeZone(TimeZone.current.identifier) }

    func setAccountTimeZone(_ zone: String) async {
        guard mode == .kiff, let tenant = kiffTenant else { return }
        let gen = accountGeneration
        timeZoneError = nil
        // The owner's act, behind the device's unlock, as KIFF asks of a phone.
        do { _ = try await signer.sign(Data("tafs.time-zone.v1|\(tenant)|\(zone)".utf8), reason: Words.Settings.TimeZone.prompt(zone: "\(zone)")) } catch { return }
        guard gen == accountGeneration else { return }
        let signer = self.signer
        kiff.tenant = tenant
        kiff.setupSigner = { try signer.signConfirmed($0) }
        defer { kiff.setupSigner = nil }
        var confirmed = false
        do {
            _ = try await kiff.setTimeZone(zone)
            guard gen == accountGeneration else { return }
            confirmed = true
            let account = try await kiff.me()
            guard gen == accountGeneration else { return }
            kiffAccount = account
            presentationGeneration += 1
            activityPages = [:]; runPages = [:]; tafSetups = [:]; knobs = [:]; works = [:]; tafItems = [:]
            try await cloud.syncTimeZone()
            guard gen == accountGeneration else { return }
        } catch {
            guard gen == accountGeneration else { return }
            timeZoneError = confirmed ? Words.Settings.accountZoneChangedSchedulesCould(why: "\(error.localizedDescription)") : Words.Settings.TimeZone.notChanged(why: "\(error.localizedDescription)")
        }
        if confirmed, gen == accountGeneration {
            await refresh()
            if let id = tafOnScreen { await loadTafSetup(id); await loadKnob(id) }
        }
    }
    /// The person's code sign-in setting (Account › Sign-in): nil until read.
    @Published private(set) var codeSignIn: KIFFClient.CodeSignIn?
    @Published private(set) var codeSignInError: String?
    @Published private(set) var codeSignInBusy = false

    func loadCodeSignIn() async {
        guard mode == .kiff else { return }
        let gen = accountGeneration
        do {
            let setting = try await kiff.codeSignIn()
            guard gen == accountGeneration else { return }
            codeSignIn = setting
            codeSignInError = nil
        } catch {
            guard gen == accountGeneration else { return }
            codeSignInError = Words.Settings.SignInCode.notLoaded(why: "\(error.localizedDescription)")
        }
    }

    /// Off goes straight from the app. KIFF emails the person about the change.
    func turnCodeSignInOff() async {
        guard mode == .kiff, !codeSignInBusy else { return }
        let gen = accountGeneration
        codeSignInBusy = true
        defer { codeSignInBusy = false }
        do {
            let setting = try await kiff.turnCodeSignInOff()
            guard gen == accountGeneration else { return }
            codeSignIn = setting
            codeSignInError = nil
        } catch {
            guard gen == accountGeneration else { return }
            codeSignInError = Words.Settings.SignInCode.notChanged(why: "\(error.localizedDescription)")
        }
    }

    /// On opens KIFF's own Settings › Sign-in page in the sheet: turning it on needs a recent sign-in, which a device session
    /// never passes. The setting is read again when the sheet closes, whichever way it closed.
    func turnCodeSignInOn() async {
        guard mode == .kiff, !codeSignInBusy else { return }
        codeSignInBusy = true
        defer { codeSignInBusy = false }
        let page = kiff.webURL.appendingPathComponent("dashboard").appendingPathComponent("sign-in")
        do {
            _ = try await VendorSignIn.kiffSheet().signIn(at: page)
        } catch VendorSignIn.SignInError.cancelled {
        } catch {
            codeSignInError = Words.Settings.SignInCode.notChanged(why: "\(error.localizedDescription)")
            return
        }
        await loadCodeSignIn()
    }

    /// Whether this phone's KIFF session holds its signing key. A session from before
    /// the phone sent its key cannot answer: sign in again.
    var sessionHasKey = false
    /// Whether KIFF holds this phone's approval key for the session (kiff/tafs#233): then
    /// what grants authority is signed by it, under Face ID the key itself checks.
    private(set) var sessionHasApprovalKey = false

    /// Coach talks first on this phone: tafs cloud's start is exactly Coach's agent alone (`talksFirstStartable`), and
    /// this session holds its approval key and isn't view-only (a `GET /v1/me` that says view-only sets `approvalViewOnly`
    /// and leaves the key flag as it was), so KIFF takes the draft. A view-only session (a phone
    /// with no Face ID or Touch ID) keeps the wall and Check again.
    var coachTalksFirst: Bool {
        sessionHasApprovalKey && !approvalViewOnly && coachStart?.talksFirstStartable(coachAgent: Self.setupAgent) == true
    }
    /// Download my data as tafs cloud keeps it for this person; nil until read, or where tafs cloud has it off (then
    /// Settings keeps Export my chats). Set by `AppModel+DataExport`.
    @Published var dataExport: TafsCloud.DataExport?
    /// Whether tafs cloud answered Download my data at all (`GET /v1/me/data-export` not 404).
    @Published var dataExportOn = false
    /// KIFF holds an approval key for the session that isn't this phone's (it changed after
    /// registering, or another was registered): approving waits for a new sign-in.
    @Published private(set) var approvalKeyLost = false
    /// KIFF keeps this session view-only (`view_only`): the phone signed in with no approval key while the
    /// person has another device that approves, so it gains none here. Approving takes a new sign-in on
    /// this phone, or the other phone; KIFF is asked nothing more of it until then.
    @Published private(set) var approvalViewOnly = false
    /// What the person reads while this phone can't approve: the view-only words, or the lost key's.
    /// A view-only Mac says how a Mac is added from a phone; a phone or tablet, to sign in again or use the other phone.
    var approvalKeyLostWords: String {
        guard approvalViewOnly else { return KIFFClient.approvalKeyLost }
        if ThisDevice.isMac { return Words.Approval.viewOnlyMac }
        // No approval key on this phone at all (no Face ID or fingerprint enrolled): signing in again changes nothing until one
        // is added, so it says that, as Android's `viewOnlyLine` (tafs#1661). Sign in again stays offered.
        return noApprovalKeyHere ? Words.Approval.addFaceIdFirst(device: "\(ThisDevice.kind)") : Words.Approval.viewOnly
    }
    /// This device holds no approval key: no Face ID, Touch ID or fingerprint is enrolled, so it can't approve until one is.
    var noApprovalKeyHere: Bool { signer.approvalPublicKeyDER.isEmpty }
    /// A re-link waiting for the person's browser: the code to check there, and the page.
    struct Relink: Equatable { let userCode: String; let url: URL }
    @Published private(set) var relink: Relink?
    private var relinkTask: Task<Void, Never>?
    private let signer: ApprovalSigning
    /// The device key's confirmed signature over planque's request bytes, as the signed grants read and Disconnect use it:
    /// handed to planque for one call, never the key or the signer itself.
    func planqueSigning() -> @MainActor (Data) throws -> String {
        let signer = self.signer
        return { try signer.signConfirmed($0) }
    }
    private let store: SampleStore?
    private let clock: () -> Date
    private var scriptPosition: [UUID: Int] = [:]
    private var templateOf: [UUID: String] = [:]
    private var holderIDs: [String: UUID] = [:]
    /// Whether the tafs shown are this account's: remembered, or read from KIFF (#91).
    @Published private(set) var listLoaded = false
    /// Signed in to KIFF and its tafs not shown yet: the first launch after a sign-in.
    var loadingList: Bool { mode == .kiff && !listLoaded }
    /// KIFF couldn't be read and no list was shown yet: "Couldn't load", never "No tafs yet".
    @Published private(set) var listUnread = false
    /// Home's read, for Needs you's parts it lists (steps, sign-ins, replies, Coach's waiting chats): "Nothing is waiting"
    /// only once it's read too, and before that not yet, or couldn't load.
    /// A read that failed sets `listUnread` and then `listLoaded` too (no longer loading), so the failure is asked first.
    var homeRead: ListRead { mode != .kiff ? .read : listUnread ? .unread : listLoaded ? .read : .reading }

    /// Called whenever the held calls change, so the lock screen can follow.
    var onHeldChanged: (@MainActor ([HeldCall], [Taf], [UUID: String]) -> Void)?

    /// This phone's push token (hex), once iOS gives it (`pushTokenArrived`).
    @Published private(set) var pushToken: String?
    /// Whether tafs cloud can alert this account's phones about held calls while tafs is
    /// closed; nil until tafs cloud has said.
    @Published private(set) var alertsReady: Bool?
    @Published private(set) var turningOnAlerts = false
    /// The owner answered the offer of alerts made right after signing in, here: it isn't
    /// made again (Needs you still offers them).
    @Published private(set) var alertsOffered = false
    static let alertsOfferedKey = "tafs.alerts.offered"

    /// Alerts are offered up front, once, right after signing in, before the owner gives a taf
    /// work (the 755 retest): on the iPhone the first held call came with no alert, because
    /// alerts were offered only in Needs you, afterwards.
    var offerAlertsUpFront: Bool {
        // Not yet known (nil) counts as off: a phone that never allowed notifications has no
        // push token, so tafs cloud is never asked. Once the tafs are in, not mid-sign-in.
        mode == .kiff && listLoaded && sessionHasKey && canAnswerHolds != false && (alertsReady == false || (alertsReady == nil && pushToken == nil)) && !alertsOffered
            && remembered?.bool(forKey: Self.alertsOfferedKey) != true
    }

    /// The owner turned alerts on from the offer, or said not now.
    func answerAlertsOffer() {
        alertsOffered = true
        remembered?.set(true, forKey: Self.alertsOfferedKey)
    }
    /// Asks iOS for a push token; the app delegate hands it to `pushTokenArrived`.
    var requestPushToken: (@MainActor () -> Void)?
    /// Asks the owner to allow notifications. Returns whether they are allowed.
    var askNotificationPermission: (@MainActor () async -> Bool)?
    /// Which APNs this build's token belongs to: Xcode's builds use the sandbox.
    static var pushEnvironment: String {
        #if DEBUG
        return "sandbox"
        #else
        return "production"
        #endif
    }

    init(ownerName: String = Words.Common.you,
         signer: ApprovalSigning = ApprovalSigner(),
         kiff: KIFFClient = KIFFClient(),
         cloud: TafsCloud = TafsCloud(),
         planque: PlanqueClient = PlanqueClient(),
         vendorSignIn: VendorSigningIn = VendorSignIn(),
         store: SampleStore? = nil,
         remembered: UserDefaults? = nil,
         purchases: Purchases? = nil,
         clock: @escaping () -> Date = Date.init,
         passkeyMaker: PasskeyMaking = PasskeyMaker()) {
        self.purchases = purchases ?? Purchases()
        self.ownerName = ownerName
        self.signer = signer
        self.kiff = kiff
        self.cloud = cloud
        self.planque = planque
        self.vendorSignIn = vendorSignIn
        self.passkeyMaker = passkeyMaker
        self.store = store
        self.remembered = remembered
        self.clock = clock
        // Each purchase goes to KIFF for this account before the App Store is told it's done.
        self.purchases.record = { [weak self] signed, requestID in
            guard let self, self.mode == .kiff else { throw KIFFClient.KIFFError.unauthorized }
            try await self.kiff.recordPurchase(signedTransaction: signed, requestID: requestID)
        }
        self.purchases.recorded = { [weak self] in await self?.refreshUsage() }
        // KIFF wants the approval key this phone doesn't hold (kiff/tafs#233).
        self.kiff.approvalKeyRequired = { [weak self] in self?.lostApprovalKey() }
        // The device's id, read when a signature needs it and it isn't known (kiff/planque#12).
        self.planque.deviceLoader = { [weak self] in
            guard let self, self.mode == .kiff, self.sessionHasKey else { return nil }
            return try? await self.kiff.thisDeviceID()
        }
    }

    /// Restores where the owner left off: signed in to KIFF, or the saved sample.
    func restore() async {
        if let token = Keychain.load(Self.tokenAccount) {
            await resumeSession(token, tenant: Keychain.load(Self.tenantAccount), keyed: Keychain.load(Self.keyedAccount) == "1")
        } else if let snapshot = store?.load() {
            apply(snapshot)
            mode = .sample
        }
    }

    /// Goes on with a KIFF session kept from an earlier launch: the remembered list in the
    /// first frame (#91), then KIFF's.
    func resumeSession(_ token: String, tenant: String?, keyed: Bool) async {
        kiff.token = token
        cloud.token = token
        kiffTenant = tenant
        sessionHasKey = keyed
        // Whether the phone is online, as on a fresh sign-in: a launch with a kept session watches the network too, or the chats
        // would never learn they're offline after the first launch.
        watchNetwork()
        // The approval key counts only while it's the one KIFF registered: a key made anew
        // since (the passcode turned off and on, the Keychain item lost) registers again,
        // and KIFF's answer says whether it may.
        forgetApprovalKey()
        let key = signer.approvalPublicKeyDER
        if keyed, !key.isEmpty, KIFFClient.sameKey(Keychain.load(Self.approvalKeyedAccount), key) {
            useApprovalKey()
        }
        showRememberedList()
        mode = .kiff
        await refresh()
        // A session from before the approval key registers it once (kiff/tafs#233).
        await registerApprovalKey()
        await syncPush()
        // A purchase KIFF didn't record before the app closed goes now.
        await purchases.sendUnfinished()
    }

    // MARK: Reading

    var signedIn: Bool { mode != .signedOut }
    func taf(_ id: UUID) -> Taf? {
        if let trying = trialTaf(id) { return trying }
        return tafs.first { $0.id == id } ?? otherAgents.first { $0.id == id }
    }
    func entries(for tafID: UUID) -> [RecordEntry] { record.filter { $0.tafID == tafID } }
    func heldCalls(for tafID: UUID) -> [HeldCall] { held.filter { $0.tafID == tafID } }

    /// The tafs as listed: one waiting on the owner first, then the one used or at work most
    /// recently (its latest call, or the latest message in its chat), so the taf the owner just
    /// worked with is at the top, not somewhere they have to scroll to (the 755 retest).
    /// Tafs with nothing yet keep tafs cloud's order, after the rest.
    /// The order is settled when the list changes or the app comes back, not on every reload:
    /// it moved while the owner looked at it (the 789 retest).
    /// A taf newly waiting on the owner still goes to the top at once.
    var listedTafs: [Taf] {
        let settled = Self.inOrder(tafs, listOrder, fallback: Self.byRecent(tafs, record: record, held: held, chats: chats, signedOut: signedOutTafs))
        return Self.waitingFirst(settled, waiting: waitingOnOwner.subtracting(waitingWhenSettled))
    }

    /// The tafs waiting on the owner when the order was last settled: already placed by it.
    private var waitingWhenSettled: Set<UUID> = []

    /// The tafs waiting on the owner: a call held for an answer, or a connection its vendor
    /// signed out, to sign in to again.
    var waitingOnOwner: Set<UUID> { Set(held.map(\.tafID)).union(signedOutTafs) }

    /// The tafs with a connection their vendor signed out.
    private var signedOutTafs: Set<UUID> { Set(tafs.map(\.id).filter { signedOut($0) != nil }) }

    /// The tafs newly waiting on the owner first, each part in the order it had.
    nonisolated static func waitingFirst(_ tafs: [Taf], waiting: Set<UUID>) -> [Taf] {
        tafs.filter { waiting.contains($0.id) } + tafs.filter { !waiting.contains($0.id) }
    }

    /// The list in two (kiff/tafs#306): the tafs this person manages, and those shared with
    /// them to use, each in the list's order. Which is which is KIFF's answer; a taf whose
    /// answer isn't in yet counts as theirs, so nothing moves into "Shared with you" and back.
    /// Whether a taf belongs in the iPad's sidebar now (the owner's layout): it has an item in Needs you (a held
    /// call, a step it handed over, a knock at its door), or it ran or changed in the last 24 hours, as tafs cloud says. The
    /// rest are in the tafs list behind the mascot.
    /// tafs cloud's `relevant_now` decides whenever Home sends it (kiff/tafs#1320), so every app lists the same tafs;
    /// the rule below is only for a tafs cloud that doesn't, and for an agent tafs doesn't run.
    func relevantNow(_ taf: Taf) -> Bool {
        let cloud = cloudTaf(for: taf.id)
        if let flag = cloud?.relevantNow { return flag }
        return Self.relevantNow(held: !heldCalls(for: taf.id).isEmpty,
                                step: cloud.map { c in yourSteps.contains { $0.taf?.id == c.id } } ?? false,
                                knock: (taf.doors ?? []).contains { $0.knocks > 0 },
                                lastRun: cloud?.lastRun, lastChange: cloud?.lastChange, now: clock())
    }

    nonisolated static func relevantNow(held: Bool, step: Bool, knock: Bool, lastRun: Date?, lastChange: Date? = nil, now: Date) -> Bool {
        if held || step || knock { return true }
        // A run, or a change (a version, its Card, a setting: tafs cloud's `last_change`), in the last 24 hours.
        return [lastRun, lastChange].contains { $0.map { now.timeIntervalSince($0) < 24 * 60 * 60 } ?? false }
    }

    var tafSections: (own: [Taf], shared: [Taf]) {
        let listed = listedTafs
        return (listed.filter { !sharedWithMe($0.id) }, listed.filter { sharedWithMe($0.id) })
    }

    /// Whether a taf was shared with this person to use, not theirs to manage.
    func sharedWithMe(_ tafID: UUID) -> Bool {
        mode == .kiff && Self.sharedWithMe(kiffAgent(for: tafID).flatMap { access[$0] })
    }

    /// KIFF's answer says use without manage; no answer yet is not "shared".
    nonisolated static func sharedWithMe(_ answer: KIFFClient.Access?) -> Bool {
        answer.map { !$0.manage } ?? false
    }

    /// The order the list was last settled in, by taf id.
    @Published private(set) var listOrder: [UUID] = []
    /// Whether the order was settled with KIFF's record read this session: the first list
    /// comes before it, so the taf used last wasn't known yet (the 870 test: the iPad opened
    /// Refunds, with Refunds 4, the one used last, at the bottom).
    private var orderHasRecord = false

    /// Settles the list's order now: when its tafs change, and when the app comes back.
    func settleListOrder() {
        listOrder = Self.byRecent(tafs, record: record, held: held, chats: chats, signedOut: signedOutTafs).map(\.id)
        waitingWhenSettled = waitingOnOwner
    }

    /// tafs in a settled order; a taf the order doesn't know yet comes after, as `fallback` has it.
    nonisolated static func inOrder(_ tafs: [Taf], _ order: [UUID], fallback: [Taf]) -> [Taf] {
        guard !order.isEmpty else { return fallback }
        let place = Dictionary(order.enumerated().map { ($1, $0) }, uniquingKeysWith: { a, _ in a })
        let known = tafs.filter { place[$0.id] != nil }.sorted { place[$0.id]! < place[$1.id]! }
        return known + fallback.filter { place[$0.id] == nil }
    }

    nonisolated static func byRecent(_ tafs: [Taf], record: [RecordEntry], held: [HeldCall],
                                     chats: [UUID: [TafsCloud.ChatMessage]], signedOut: Set<UUID> = []) -> [Taf] {
        var latest: [UUID: Date] = [:]
        for e in record { latest[e.tafID] = max(latest[e.tafID] ?? .distantPast, e.at) }
        for (id, messages) in chats { if let at = messages.last?.at { latest[id] = max(latest[id] ?? .distantPast, at) } }
        let waiting = Set(held.map(\.tafID)).union(signedOut)
        return tafs.enumerated().sorted { a, b in
            let wa = waiting.contains(a.element.id), wb = waiting.contains(b.element.id)
            if wa != wb { return wa }
            let la = latest[a.element.id] ?? .distantPast, lb = latest[b.element.id] ?? .distantPast
            return la != lb ? la > lb : a.offset < b.offset
        }.map(\.element)
    }

    var workingCount: Int { tafs.filter { $0.state == .working }.count }

    /// Home's line: tafs cloud's words as sent, or, when it sent none, the app's own count of
    /// the tafs working.
    var workingWords: String { homeHeadline ?? Words.Home.working(count: workingCount) }

    /// Whether KIFF still holds this Record entry's call for an answer: a held call with its
    /// proposal is in Needs you. Before KIFF's list is read, a held entry counts as waiting.
    func isWaiting(_ entry: RecordEntry) -> Bool {
        guard mode == .kiff, listLoaded else { return true }
        return held.contains { call in
            (call.proposalID ?? call.kiffID).map(KIFFMapping.recordID) == entry.id
        }
    }

    /// Held calls KIFF said this person may not answer, by KIFF's reason: their card says so
    /// instead of offering buttons that can't work (the 789 retest), and keeps Refuse when
    /// only approving is refused.
    @Published private(set) var unanswerable: [UUID: String] = [:]

    /// Why KIFF didn't take an answer, in words, never its code (the 789 retest: "self_review").
    nonisolated static func answerRefusedWords(_ error: Error) -> String {
        if case KIFFClient.KIFFError.server(_, let message, let reason) = error,
           let words = refusalWords(message) ?? reason.flatMap(refusalWords) {
            return words
        }
        return Words.NeedsYou.Refused.other(why: "\(error.localizedDescription)")
    }

    /// KIFF's reason this person may never answer the call, which stays so: not a refusal
    /// that a moment later could take ("hold_check_unavailable"), nor any other error.
    nonisolated static func lastingRefusal(_ error: Error) -> String? {
        guard case KIFFClient.KIFFError.server(_, let message, let reason) = error else { return nil }
        return [message, reason].compactMap { $0 }.first { $0 != "hold_check_unavailable" && refusalWords($0) != nil }
    }

    /// KIFF refuses only this person's approval: they asked for the call, and a refusal
    /// grants nothing, so they may still refuse it. Every other reason takes all the answers.
    nonisolated static func refusesOnly(_ code: String) -> Bool { code == "self_review" }

    /// KIFF's reasons a person may not answer a held call, in words.
    nonisolated static func refusalWords(_ code: String) -> String? {
        switch code {
        case "self_review": return Words.NeedsYou.Refused.selfReview
        case "separation_of_duties_role": return Words.NeedsYou.Refused.approverOnly
        case "separation_of_duties_key": return Words.NeedsYou.Refused.signedInApprover
        case "card_changer": return Words.NeedsYou.Refused.cardChanger
        case "hold_check_unavailable": return Words.NeedsYou.Refused.checkUnavailable
        case "role_forbidden": return Words.NeedsYou.Refused.role
        default: return nil
        }
    }

    // MARK: Signing in with KIFF

    /// Moves on with every sign-in and sign-out, so work for one session (and its key)
    /// never outlives it, even work still running when it changes.
    private(set) var accountGeneration = 0 {
        didSet {
            phoneAlerts = nil; phoneAlertsBusy = false; phoneAlertsError = nil
            tafSetups = [:]; tafSetupErrors = [:]; connectedAgain = [:]; activityPages = [:]; runPages = [:]; timeZones = []
            recordHint = nil; recordSearch = nil; recordCase = nil; recordCaseError = nil
            recordTyping?.cancel(); recordTyping = nil
            cardUnitExceptions = []; dismissingCardUnits = []; setupContextTafID = nil; homeNeedsYou = nil; homeHeadline = nil
            homeLabels = []; homeLabelsAll = nil; listLabel = nil
            yourSteps = []; answeredSteps = []; answeringSteps = []; requestedStep = nil; answeredStillCounted = 0; coachWaitingListed = []; repliesWaiting = []
            signInNeeds = []; needsYouOrder = nil; reconnects = []; ranOut = []; ranOutUnread = false; ranOutErrors = [:]; ranOutNote = nil; siteSignInView = nil; signInProblem = [:]; unusedRefused = [:]
            coachWaitingClear = nil; settingAside = []; setAsideChats = []
            haltErrors = [:]
            alertsOffered = false
            remembered?.removeObject(forKey: Self.alertsOfferedKey)
        }
    }

    static let tokenAccount = "kiff.session"
    static let tenantAccount = "kiff.tenant"
    static let keyedAccount = "kiff.session-keyed"
    static let approvalKeyedAccount = "kiff.session-approval-keyed"

    /// How long a sign-in poll waits before asking KIFF again, at least; and how often it
    /// looks whether the app came back meanwhile.
    var signInSlice: UInt64 = 500_000_000
    /// The least time between two polls, in seconds, whatever KIFF advertises.
    var signInMinimumInterval = 2
    private var signInNudged = false

    /// The app came back to the foreground: the sign-in asks KIFF again at once, so an
    /// approval made in the browser signs the phone in without a wait.
    func nudgeSignIn() { signInNudged = true }

    // MARK: Signing in inside the app (docs/onboarding.md)

    /// KIFF's sign-in in the system's own sheet (`AppSignIn`), then the device flow's own session with this device's
    /// keys and the terms version the welcome's tick agreed to. Throws `AppSignIn.Failure.closed` when the person closed
    /// the sheet, and `KIFFError.termsOutdated` when the terms changed since the tick. A device without a Secure Enclave
    /// holds no key, so it signs in sending none: no `publicKey` and no `approvalPublicKey`.
    func signInInApp(termsVersion shown: String? = nil, sheet: VendorSigningIn) async throws {
        // The version read when the welcome showed, so the one sent is the one the person saw; read now only if it
        // couldn't be then.
        let termsVersion: String
        if let shown { termsVersion = shown } else { termsVersion = try await appTermsVersion() }
        // Ticked again after `terms_outdated`, within the code's minute: KIFF kept the code, so it's sent again with the
        // new version and the sheet isn't opened twice.
        let code: String, verifier: String
        if let kept = keptAppCode, clock().timeIntervalSince(kept.at) < AppSignIn.codeLifetime {
            (code, verifier) = (kept.code, kept.verifier)
        } else {
            let pkce = AppSignIn.PKCE.make()
            let state = AppSignIn.makeState()
            let url = AppSignIn.authorizeURL(base: kiff.baseURL, pkce: pkce, state: state, language: KIFFClient.appLanguage)
            let callback: URL
            do {
                callback = try await sheet.signIn(at: url)
            } catch VendorSignIn.SignInError.cancelled {
                throw AppSignIn.Failure.closed
            }
            (code, verifier) = (try AppSignIn.code(from: callback, state: state), pkce.verifier)
        }
        // Stopped meanwhile (the box unticked): no code is traded.
        try Task.checkCancellation()
        keptAppCode = nil
        let key = signer.publicKeyDER
        let approvalKey = signer.approvalPublicKeyDER
        let token: KIFFClient.DeviceToken
        do {
            // Once sent, KIFF's answer is heard to its end, in a task an untick can't cancel: a session KIFF made as
            // the box was unticked is then ended at KIFF (`takeSession`), never dropped with nobody ending it.
            let kiff = kiff, name = Words.Settings.Devices.thisDeviceName(device: "\(ThisDevice.kind)")
            let exchange = Task {
                try await kiff.appToken(code: code, verifier: verifier, termsVersion: termsVersion,
                                        publicKey: key.isEmpty ? nil : key,
                                        approvalPublicKey: key.isEmpty || approvalKey.isEmpty ? nil : approvalKey,
                                        deviceName: name, platform: key.isEmpty ? nil : ThisDevice.platform,
                                        kind: ThisDevice.kiffKind)
            }
            token = try await exchange.value
        } catch KIFFClient.KIFFError.termsOutdated {
            // KIFF answers this before spending the code: kept, in memory only, for the new tick.
            keptAppCode = KeptAppCode(code: code, verifier: verifier, at: clock())
            throw KIFFClient.KIFFError.termsOutdated
        }
        try await takeSession(token, stopped: Task.isCancelled)
    }

    /// An in-app sign-in's code KIFF kept after `terms_outdated` (it answers that before spending the code), with its
    /// verifier: in memory only, and for at most the code's minute.
    struct KeptAppCode: Equatable {
        let code: String
        let verifier: String
        let at: Date
    }
    private(set) var keptAppCode: KeptAppCode?

    /// The terms version in force at KIFF, read when the welcome shows its tick (`AppSignIn`).
    func appTermsVersion() async throws -> String { try await kiff.appTermsVersion() }

    // MARK: Signing in from another phone (KIFF's pairing contract §5.8)

    /// How long between two claims: at least 3 s (§5.4), longer when KIFF says to slow down.
    var pairClaimInterval: UInt64 = 3_000_000_000

    /// A pairing offer shown on this device, with the claim's proof its device key signed once.
    struct PairingStart: Equatable {
        let offer: PairingOffer
        let proof: String
    }

    /// This device holds no key (no Secure Enclave): it can't be paired, and signs in with KIFF instead.
    struct CannotPair: LocalizedError {
        /// Worked out where it's thrown, on the main actor, where the device's kind is read.
        let message: String
        var errorDescription: String? { message }
    }

    /// Makes the QR this device shows, from the keys it already holds, and signs the claim's proof with
    /// the device key, with no prompt, as Android and Windows do: the QR shows as soon as the screen opens,
    /// and a renewed code asks nothing either. What protects the account is the other phone's approval,
    /// behind its own Face ID, after the person compares the check code.
    func startPairingSignIn() async throws -> PairingStart {
        let key = signer.publicKeyDER, approvalKey = signer.approvalPublicKeyDER
        guard !key.isEmpty, !approvalKey.isEmpty else { throw CannotPair(message: Words.SignIn.pairNoKey(device: "\(ThisDevice.kind)")) }
        let offer = PairingOffer.make(publicKey: key, approvalKey: approvalKey,
                                      name: Words.Settings.Devices.thisDeviceName(device: "\(ThisDevice.kind)"),
                                      platform: ThisDevice.platform,
                                      deviceKind: PairingOffer.deviceKind(platform: ThisDevice.platform, kiffKind: ThisDevice.kiffKind),
                                      nonce: PairingOffer.freshNonce(), now: clock())
        let proof = try signer.signConfirmed(offer.claimMessage)
        return PairingStart(offer: offer, proof: proof)
    }

    /// The terms version the welcome's tick agreed to (`Onboarding`), sent with every pairing claim so KIFF records the
    /// consent for this device. A claim needs it: with none (the sheet closed, the box unticked), nothing is claimed.
    var pairingTermsVersion: String?

    /// The pairing sheet closed (done, Cancel, a swipe or changed terms): no ticked version outlives it.
    func pairingClosed() { pairingTermsVersion = nil }

    /// Claims until the other phone approves (at least 3 s apart, slower when KIFF asks), then uses the
    /// session, bound to this device's two keys. Throws `expired` when the code runs out first, and
    /// `termsOutdated` when the terms changed since the tick (nothing is claimed then).
    func finishPairingSignIn(_ start: PairingStart) async throws {
        var interval = pairClaimInterval
        while clock() < start.offer.expires {
            var waited: UInt64 = 0
            while waited < interval {
                try await Task.sleep(nanoseconds: min(signInSlice, interval - waited))
                waited += signInSlice
            }
            do {
                // Read at each claim, where a claim without it is refused: the sheet closed or the box unticked
                // (`pairingClosed`) leaves none, and the pairing stops.
                guard let termsVersion = pairingTermsVersion else { throw CancellationError() }
                // Heard to its end, as Continue's exchange is: a claim KIFF granted as the sheet closed is ended there.
                let kiff = kiff
                let claim = Task {
                    try await kiff.claimPairing(nonce: start.offer.nonce, pub: start.offer.pub, proof: start.proof,
                                                termsVersion: termsVersion)
                }
                let token = try await claim.value
                // A claim KIFF answered after the sheet closed or the box was unticked (no version now) isn't kept.
                try await takeSession(token, stopped: Task.isCancelled || pairingTermsVersion == nil)
                pairingTermsVersion = nil
                return
            } catch KIFFClient.KIFFError.authorizationPending {
                continue
            } catch KIFFClient.KIFFError.slowDown {
                interval += 2_000_000_000
            } catch where Self.transient(error) {
                continue
            }
        }
        throw KIFFClient.KIFFError.expired
    }

    /// Uses a session KIFF just handed over, unless the person stopped that way of signing in meanwhile
    /// (Continue, or Show the code): then it's never kept, and it's ended at KIFF with its own token, so only
    /// the way the person chose can land and nothing is left half-held. Throws `CancellationError` then.
    func takeSession(_ token: KIFFClient.DeviceToken, stopped: Bool) async throws {
        guard !stopped else {
            // In its own task: the way in was usually stopped by cancelling its task, which would cancel this too.
            let kiff = kiff
            await Task { try? await kiff.signOut(bearer: token.accessToken) }.value
            throw CancellationError()
        }
        await useSession(token.accessToken, tenant: token.tenant, viewOnly: token.viewOnly)
    }

    /// A failure worth trying again: the network, or KIFF briefly not answering.
    static func transient(_ error: Error) -> Bool {
        if let e = error as? URLError {
            return [.networkConnectionLost, .notConnectedToInternet, .timedOut, .cannotConnectToHost,
                    .cannotFindHost, .dnsLookupFailed, .internationalRoamingOff, .dataNotAllowed].contains(e.code)
        }
        if case KIFFClient.KIFFError.server(let status, _, _) = error { return status >= 500 || status == 429 }
        return false
    }

    /// Starts using a KIFF session: keeps it in the Keychain, clears what belonged to any
    /// earlier session, and loads this one's Cards and tafs. A session from the device-flow
    /// sign-in names its account (`tenant`) and holds this phone's signing key.
    /// `viewOnly`: KIFF said at sign-in that this session approves nothing (`approval_mode: view`), so
    /// the app says so from the start and never asks for Face ID or Touch ID for an approval KIFF would refuse.
    func useSession(_ token: String, tenant: String? = nil, viewOnly: Bool = false) async {
        Keychain.save(token, for: Self.tokenAccount)
        // A new session's mark for the watch, whoever signed in: the watch wipes what it kept for the one before, and the
        // alerts of the one before go (`PhoneWatchMark`).
        PhoneWatchMark.removeAlerts()
        PhoneWatchMark.tellWatch(PhoneWatchMark.began())
        if let tenant {
            Keychain.save(tenant, for: Self.tenantAccount)
            Keychain.save("1", for: Self.keyedAccount)
        } else {
            Keychain.delete(Self.tenantAccount)
            Keychain.delete(Self.keyedAccount)
        }
        kiffTenant = tenant
        sessionHasKey = tenant != nil
        Keychain.delete(Self.approvalKeyedAccount)
        // Whether the phone is online, for the chats: no internet, and a chat says so and holds what's sent until it's back.
        watchNetwork()
        forgetApprovalKey()
        if viewOnly {
            // As KIFF's `403 view_only` to the approval key does: say so, and ask nothing more of it.
            approvalKeyLost = true
            approvalViewOnly = true
        }
        // An approval window is the last session's: a new sign-in opens its own.
        forgetWindow()
        kiff.token = token
        cloud.token = token
        doorModels = [:]; chatKnocks = [:]; works = [:]; tafItems = [:]; workErrors = [:]; sendingAgain = []; knobs = [:]; knobChanges = [:]; eventSubscriptionReceipts = [:]; eventApprovals = []; runNowWords = [:]
        holderIDs = [:]; halts = [:]; haltUnread = [:]; chats = [:]; chatErrors = [:]; memories = [:]; memoryErrors = [:]; versions = [:]; versionErrors = [:]; openTrials = [:]; trialChats = [:]; trialErrors = [:]; cardlessTries = [:]; switches = [:]; trialChecks = [:]; checksNotMoved = [:]; changedVersionCards = [:]; staleVersionCards = [:]; versionsRead = []
        listLoaded = false; listUnread = false
        remembered?.removeObject(forKey: Self.listKey) // an earlier session's tafs never show in this one
        unfinishedRemovals = []
        doorsOffered = []
        grants = []; planqueReadFor = nil
        // A computer's asks are this account's: none is drawn or answered under the next one.
        asks = []; askFrames = [:]; askTogether = [:]; askUnchecked = []; askError = nil; notMeOutcome = nil
        connectApps = nil; connectStart = nil; connectAppsQuery = ""; connectAppsRequest = nil
        clearingRemoved = false; clearNote = nil
        grantsReadFor = []
        refusedRequests = []
        setupStream?.cancel(); setupStream = nil; setupLive = nil
        setupTaf = nil; coachTalkedFirst = false; dataExport = nil; dataExportOn = false; setupThread = SetupThread(); setupAwaiting = nil; setupDrafts = [:]; kindPicks = [:]; kindPreviews = [:]; kindPickWhy = [:]; reaskCards = [:]; reaskAsks = [:]; setupDraftErrors = [:]; answered = []; setupError = nil
        setupUnsent = []; setupBoxes = [:]; setupBoxMoves = [:]; setupFreshSent = nil; setupSendingFrom = [:]; cardNotes = [:]; setupSettled = []; setupEnded = nil; setupChat = nil; setupHanded = false; coachStart = nil; coachTools = nil; coachToolsAsked = false; coachToolsError = nil; setupFresh = false; setupChats = []; archivedSetupChats = []; chatDeleteWords = nil; setupSent = []; chatSent = [:]; recipes = nil; gallery = nil; suggestions = nil; suggestionsBusy = false; suggestionsError = nil; calendarState = nil; calendarRead = nil; calendarError = nil
        chatStreams.values.forEach { $0.cancel() }; chatStreams = [:]; chatStates = [:]; kiffAccount = nil; chatFiles = [:]; fileNotices = [:]; Self.removeOpenedFiles()
        usage = nil; offering = nil; offeringError = nil; usageError = nil; balance = nil; balanceError = nil; balanceStale = false; planMessage = nil; purchaseConfirm = nil; confirmReads = 0; credits = nil; previousCredits = nil; tafCredits = [:]; creditsError = nil; previousCreditsError = nil; tafCreditsError = [:]
        groups = []; people = []; access = [:]; peopleError = nil; peopleLastRead = nil; sharesByAgent = [:]; sharesLastRead = [:]
        knobReads.values.forEach { $0.cancel() }; knobReads = [:] // a dial read in flight is never shared with another account
        planque.deviceID = nil
        forgetAIConsent()
        voice.signedOut()
        // What waited for the internet was the account's that wrote it: it goes with it, never sent for another.
        waitingMessages = []; waitingCoach = []
        accountGeneration += 1
        chatPlanNeeded = [:]; setupPlanNeeded = nil
        tafs = []; listOrder = []; waitingWhenSettled = []; orderHasRecord = false; otherAgents = []; held = []; heldUnread = 0; heldReadState = .reading; asksUnread = false; record = []; recordReadState = .reading; decided = [:]; devices = []; unreachable = nil; retries = 0; retryingRefresh = false; retrying?.cancel()
        alertsReady = nil
        canAnswerHolds = nil
        // The first run, in the same step that shows Home, so it never comes later over a screen already in use: once per
        // device (`Onboarding.celebrates`), marked as it's raised. Never in sample mode or the screenshots.
        if !Screenshots.enabled, Onboarding.celebrates(defaults: onboardingDefaults) {
            onboardingDefaults.set(true, forKey: Onboarding.connectedSeenKey)
            justConnected = true
        }
        mode = .kiff
        // Its own task: switching to .kiff takes the sign-in screen away, which cancels the
        // task that signed in, and a cancelled refresh would leave the list loaded and empty
        // ("No tafs yet") until the owner pulled to refresh.
        await Task { [self] in
            await refresh()
            await registerApprovalKey()
            await syncPush()
            await purchases.sendUnfinished()
        }.value
    }

    /// Makes sure KIFF holds this phone's approval key for the session (kiff/tafs#233): sent
    /// at sign-in, or, for a session from before, registered once, signed by the current key.
    /// It counts only once KIFF says so: registered now, or the session has one already
    /// (409). A KIFF without the route yet (404), or a failure, leaves the current key
    /// signing everything, as before, and the next launch tries again.
    func registerApprovalKey() async {
        guard mode == .kiff, sessionHasKey, !sessionHasApprovalKey, !approvalKeyLost, let tenant = kiffTenant else { return }
        let key = signer.approvalPublicKeyDER
        guard !key.isEmpty else { return }
        let gen = accountGeneration
        let signer = self.signer
        kiff.tenant = tenant
        let held: String?
        do {
            held = try await kiff.registerApprovalKey(key, signer: { try signer.signConfirmed($0) })
        } catch KIFFClient.KIFFError.approvalKeyExists(let fingerprint) {
            held = fingerprint // the key sent at sign-in, or another
        } catch KIFFClient.KIFFError.server(403, "view_only", _) {
            // KIFF keeps this session view-only: say so, once, and ask nothing more of it until a new sign-in.
            guard gen == accountGeneration else { return }
            approvalKeyLost = true
            approvalViewOnly = true
            return
        } catch {
            return
        }
        guard gen == accountGeneration else { return }
        // KIFF's fingerprint says which key it holds: only ours lets this phone approve.
        guard KIFFClient.sameKey(held, key) else {
            Keychain.delete(Self.approvalKeyedAccount)
            approvalKeyLost = true
            return
        }
        Keychain.save(KIFFClient.fingerprint(key), for: Self.approvalKeyedAccount)
        useApprovalKey()
    }

    /// Check again, on a phone that signed in with no Face ID or Touch ID (findings 1 and 5, 8 Dec): once one is added, the
    /// approval key is made now, and registered once for this session, signed by the device key, with no new sign-in (KIFF
    /// takes a later key for a session that had none). True once KIFF holds it. Still none enrolled,
    /// and nothing changes: the line says where to add one. A key KIFF lost isn't this: that's a new sign-in.
    func registerLaterApprovalKey() async -> Bool {
        guard mode == .kiff, sessionHasKey, !sessionHasApprovalKey else { return sessionHasApprovalKey }
        if noApprovalKeyHere { _ = signer.makeApprovalKeyIfMissing() }
        guard !noApprovalKeyHere else { return false }
        // The view-only gate stood only because this phone had no key to give: it's asked again, once.
        let wasViewOnly = approvalViewOnly, wasLost = approvalKeyLost
        if approvalViewOnly {
            approvalViewOnly = false
            approvalKeyLost = false
        }
        await registerApprovalKey()
        // Not taken, for any reason: the screen goes on saying what's true (KIFF still refuses approvals here).
        if !sessionHasApprovalKey {
            approvalViewOnly = approvalViewOnly || wasViewOnly
            approvalKeyLost = approvalKeyLost || wasLost
        }
        return sessionHasApprovalKey
    }

    /// This phone has an approval key that KIFF doesn't hold for the session: what that key signs,
    /// KIFF can't check. A signer with no approval key signs everything with its one key.
    var approvalKeyUnheld: Bool { !signer.approvalPublicKeyDER.isEmpty && !sessionHasApprovalKey }

    /// What Start says then, the line both apps use: KIFF didn't accept the key, try again; from
    /// the second refusal in a row, where to write too. A key KIFF holds another of keeps the lost
    /// key's words.
    private func approvalKeyRefused() -> String {
        if approvalKeyLost { return approvalKeyLostWords }
        approvalKeyRefusals += 1
        return approvalKeyRefusals >= 2 ? Words.Approval.keyNotAccepted + "\n" + Words.Approval.keyNotAcceptedSupport : Words.Approval.keyNotAccepted
    }
    /// How many Starts in a row KIFF didn't take this device's approval key on: a key KIFF takes,
    /// or a new session, starts again from none.
    private(set) var approvalKeyRefusals = 0

    /// From now on, what grants authority is signed by the approval key.
    private func useApprovalKey() {
        approvalKeyRefusals = 0
        sessionHasApprovalKey = true
        approvalKeyLost = false
        approvalViewOnly = false
        let signer = self.signer
        kiff.approvalSigner = { try signer.signApprovalConfirmed($0) }
    }

    private func forgetApprovalKey() {
        approvalKeyRefusals = 0
        cancelRelink()
        sessionHasApprovalKey = false
        approvalKeyLost = false
        approvalViewOnly = false
        kiff.approvalSigner = nil
    }

    /// KIFF answered that an act needs the approval key this phone doesn't hold: approving
    /// waits for a new sign-in, and says so.
    private func lostApprovalKey() {
        sessionHasApprovalKey = false
        approvalKeyLost = true
        kiff.approvalSigner = nil
        Keychain.delete(Self.approvalKeyedAccount)
    }

    /// Lets this phone approve again after its faces or fingerprints changed, with no
    /// sign-out (kiff/tafs#233, case 2). The new approval key signs KIFF's re-link message
    /// under Face ID or Touch ID, the device key signs the request, and the person approves
    /// the new key in their browser; the session, its alerts and its list stay. Returns the
    /// page to open, or nil when it couldn't start (`lastError` says why).
    @discardableResult
    func startRelink() async -> URL? {
        // A view-only session can't be re-linked: KIFF refuses it, so only a new sign-in, or the other phone, approves.
        guard mode == .kiff, approvalKeyLost, !approvalViewOnly, sessionHasKey, relink == nil, let tenant = kiffTenant else { return nil }
        let key = signer.approvalPublicKeyDER
        guard !key.isEmpty else {
            lastError = Words.Approval.addFaceIdFirst(device: "\(ThisDevice.kind)")
            return nil
        }
        let gen = accountGeneration
        let signedAt = ISO8601DateFormatter().string(from: clock())
        let message = KIFFClient.relinkMessage(tenant: tenant, deviceKey: signer.publicKeyDER, newKey: key, signedAt: signedAt)
        let proof: String
        do {
            proof = try await signer.signApproval(message, reason: Words.Approval.approveAgainOnDevice(device: "\(ThisDevice.kind)"))
        } catch {
            lastError = KIFFClient.notRecognized
            return nil
        }
        guard gen == accountGeneration else { return nil }
        let signer = self.signer
        kiff.tenant = tenant
        let start: KIFFClient.DeviceStart
        do {
            start = try await kiff.startRelink(approvalPublicKey: key, signedAt: signedAt, signature: proof,
                                               signer: { try signer.signConfirmed($0) })
        } catch KIFFClient.KIFFError.server(404, _, _) {
            lastError = Words.Kiff.kiffCanNotDoSign(device: "\(ThisDevice.kind)")
            return nil
        } catch {
            lastError = Words.SignIn.couldNotStart(why: "\(error.localizedDescription)")
            return nil
        }
        guard gen == accountGeneration, let url = URL(string: start.verificationURIComplete) else { return nil }
        relink = Relink(userCode: start.userCode, url: url)
        relinkTask = Task { [weak self] in await self?.finishRelink(start, key: key, generation: gen) }
        return url
    }

    /// Polls a re-link until the browser approves it, or it expires or is cancelled.
    private func finishRelink(_ start: KIFFClient.DeviceStart, key: Data, generation gen: Int) async {
        defer { if gen == accountGeneration { relink = nil; relinkTask = nil } }
        var interval = UInt64(max(start.interval, signInMinimumInterval)) * 1_000_000_000
        let deadline = clock().addingTimeInterval(TimeInterval(start.expiresIn))
        while clock() < deadline {
            var waited: UInt64 = 0
            while waited < interval && !signInNudged {
                guard (try? await Task.sleep(nanoseconds: min(signInSlice, interval - waited))) != nil else { return }
                waited += signInSlice
            }
            signInNudged = false
            guard !Task.isCancelled, gen == accountGeneration else { return }
            do {
                let held = try await kiff.pollRelink(deviceCode: start.deviceCode)
                guard gen == accountGeneration else { return }
                // KIFF's fingerprint says which key it holds now: only ours lets this phone approve.
                guard KIFFClient.sameKey(held, key) else {
                    lastError = approvalKeyLostWords
                    return
                }
                Keychain.save(KIFFClient.fingerprint(key), for: Self.approvalKeyedAccount)
                useApprovalKey()
                return
            } catch KIFFClient.KIFFError.authorizationPending {
                continue
            } catch KIFFClient.KIFFError.slowDown {
                interval += 5_000_000_000
            } catch KIFFClient.KIFFError.expired {
                break
            } catch where Self.transient(error) {
                continue
            } catch {
                lastError = Words.SignIn.couldNotFinish(why: "\(error.localizedDescription)")
                return
            }
        }
        lastError = Words.SignIn.Relink.codeExpired
    }

    /// The person gave up waiting for the browser: nothing changes, and a new re-link
    /// can start (KIFF lets the last one go when it does).
    func cancelRelink() {
        relinkTask?.cancel()
        relinkTask = nil
        relink = nil
    }

    // MARK: People, groups and sharing

    /// Whether this person may make and change groups (KIFF's members.manage).
    var canManagePeople: Bool { kiffAccount?.capabilities?.contains("members.manage") ?? false }

    /// Whether this person may answer held calls (KIFF's holds.answer): a viewer may not, so
    /// their card says who answers instead of offering buttons KIFF refuses (the 870 test:
    /// "role_forbidden"). An account from before roles lists no capabilities, and may.
    var mayAnswerHolds: Bool { Self.allows(kiffAccount?.capabilities, "holds.answer") }

    /// Whether this person may delete the account (KIFF's account.delete): it's offered only then.
    var mayDeleteAccount: Bool { Self.allows(kiffAccount?.capabilities, "account.delete") }

    /// Whether this person manages the account's billing (KIFF's billing.manage), as Android
    /// reads it: they buy and raise, and answer members' requests; anyone else asks an admin.
    /// Not KIFF's usage `can_add_tasks`, which it has sent as false since credits.
    var managesBilling: Bool { Self.managesBilling(kiffAccount?.capabilities) }

    nonisolated static func managesBilling(_ capabilities: [String]?) -> Bool { allows(capabilities, "billing.manage") }

    nonisolated static func allows(_ capabilities: [String]?, _ capability: String) -> Bool {
        capabilities.map { $0.contains(capability) } ?? true
    }

    /// The account this person is in, by its name, where they can always see it (the 870 test:
    /// signed in to their own empty account, the app didn't say so). Nil outside KIFF.
    var accountLabel: String? { mode == .kiff ? kiffAccount?.name : nil }

    /// This person, as KIFF lists the account's people.
    var me: KIFFClient.Person? { people.first { $0.you == true } }

    /// Whether this person may change a group's people: members.manage, or its manager.
    func managesGroup(_ group: KIFFClient.Group) -> Bool {
        canManagePeople || group.members.contains { $0.subject == me?.subject && $0.isManager }
    }

    func person(_ subject: String) -> KIFFClient.Person? { people.first { $0.subject == subject } }

    /// The taf a KIFF agent is, by its name; nil for an agent the app doesn't list.
    func tafName(agent: String) -> String? {
        holderIDs[agent].flatMap { taf($0)?.name }
    }

    /// Reads this person's access to each taf, on its own: one who may not read the account's
    /// people still manages the tafs they made. Kept as it was when it can't be read.
    func refreshAccess(gen: Int) async {
        guard mode == .kiff else { access = [:]; return }
        guard let access = try? await kiff.myAccess(), gen == accountGeneration else { return }
        self.access = access
    }

    /// What the People screen shows, as one number: it changes when a group, a member or a person does. The screen reads again slower
    /// while it stays the same (`PollPace.quietWait`).
    var peopleSignature: Int {
        var hasher = Hasher()
        hasher.combine(groups)
        hasher.combine(people)
        return hasher.finalize()
    }

    /// How long the people and each taf's shares, once read, count as fresh: the Overview opened again within it draws what
    /// it has and asks KIFF nothing (the owner's iPad: nine calls in a row on every visit, its lines filling one by one).
    nonisolated static let peopleFreshFor: TimeInterval = 5 * 60

    /// Whether a read made at `lastRead` is still fresh at `now`: never read, read longer ago than `peopleFreshFor`, or
    /// read "after" now (the clock moved back) isn't.
    nonisolated static func fresh(_ lastRead: Date?, now: Date) -> Bool {
        guard let lastRead else { return false }
        let age = now.timeIntervalSince(lastRead)
        return age >= 0 && age < peopleFreshFor
    }

    /// When the people and groups were last read, this account; nil until they are.
    private var peopleLastRead: Date?
    /// The groups and people are as KIFF gave them, and not empty for want of a read.
    var peopleRead: Bool { peopleLastRead != nil }
    /// Who each taf is shared with, by its KIFF agent, as last read this account: the Overview's "· 1 person" lines.
    @Published private(set) var sharesByAgent: [String: [KIFFClient.Share]] = [:]
    /// When each agent's shares were last read.
    private var sharesLastRead: [String: Date] = [:]

    /// Reads who a taf is shared with, unless it was read within `peopleFreshFor` (or `force`, after this device changed it):
    /// the list as now kept, nil when it couldn't be read and none is kept.
    @discardableResult
    func refreshShares(agent: String, force: Bool = false) async -> [KIFFClient.Share]? {
        guard mode == .kiff else { return nil }
        if !force, Self.fresh(sharesLastRead[agent], now: clock()) { return sharesByAgent[agent] }
        let gen = accountGeneration
        guard let list = try? await kiff.shares(agent: agent) else { return gen == accountGeneration ? sharesByAgent[agent] : nil }
        guard gen == accountGeneration else { return nil }
        sharesByAgent[agent] = list
        sharesLastRead[agent] = clock()
        return list
    }

    /// The Overview's reads as it opens (and on a pull, `force`): the people, each taf's shares, then each taf's report.
    /// What was read within `peopleFreshFor` is drawn as kept and not asked again; a report already read is kept.
    func loadOverview(force: Bool = false) async {
        await refreshPeople(force: force)
        for taf in listedTafs {
            if manages(taf.id), let agent = kiffAgent(for: taf.id) { await refreshShares(agent: agent, force: force) }
            if let cloud = cloudTaf(for: taf.id), reports[cloud.id] == nil { await loadReport(cloud) }
        }
    }

    /// Reads the account's groups, its people and this person's access to each taf. `force: false` (the Overview opening)
    /// skips it when they were read within `peopleFreshFor`.
    func refreshPeople(force: Bool = true) async {
        guard mode == .kiff else { groups = []; people = []; access = [:]; peopleLastRead = nil; return }
        if !force, Self.fresh(peopleLastRead, now: clock()) { return }
        let gen = accountGeneration
        await refreshAccess(gen: gen)
        do {
            async let g = kiff.groups()
            async let p = kiff.people()
            let (groups, people) = try await (g, p)
            guard gen == accountGeneration else { return }
            self.groups = groups.sorted { ($0.everyone == true ? 0 : 1, $0.name.lowercased()) < ($1.everyone == true ? 0 : 1, $1.name.lowercased()) }
            self.people = people.filter(\.active).sorted { $0.label.lowercased() < $1.label.lowercased() }
            peopleError = nil
            peopleLastRead = clock()
        } catch {
            guard gen == accountGeneration else { return }
            peopleError = Words.People.notRead(why: "\(error.localizedDescription)")
        }
    }

    // MARK: Devices

    /// The devices signed in as this person on the account (Settings, Devices).
    @Published private(set) var devices: [KIFFClient.Device] = []
    @Published private(set) var devicesError: String?

    func refreshDevices() async {
        // The reference set's Devices over the sample (`-screenshots YES`); none otherwise without a session.
        guard mode == .kiff, let tenant = kiffTenant else { devices = mode == .sample && Screenshots.enabled ? SampleScreens.devices() : []; return }
        let gen = accountGeneration
        kiff.tenant = tenant
        do {
            let list = try await kiff.devices()
            guard gen == accountGeneration else { return }
            devices = list
            devicesError = nil
        } catch {
            guard gen == accountGeneration else { return }
            devicesError = Words.Settings.Devices.notLoaded(why: "\(error.localizedDescription)")
        }
    }

    /// Signs another device out of the account: the approval key signs the DELETE itself, behind Face ID
    /// or Touch ID naming the device, never inside a window, since removing a device that holds an
    /// approval key or a passkey is an approval (KIFF's pairing contract). This device signs out with Sign out
    /// instead. False when it didn't go through.
    @discardableResult
    func removeDevice(_ device: KIFFClient.Device) async -> Bool {
        guard mode == .kiff, let tenant = kiffTenant, !device.thisDevice else { return false }
        let gen = accountGeneration
        let what = Words.Settings.Devices.signOutPrompt(device: device.name ?? Words.Settings.Devices.thisDevice)
        kiff.tenant = tenant
        let signedAt = SigningTime.next()
        let prepared: KIFFClient.Prepared
        let signature: String
        do {
            prepared = try kiff.prepareRemoveDevice(device.id, signedAt: signedAt)
            let named = device.name ?? Words.Settings.Devices.thisDevice
            signature = try await signer.signApproval(prepared.message, reason: PromptReason.pick(what, mac: Words.Settings.Devices.signOutPromptMac(device: named)))
        } catch {
            // Said, never silent: not confirmed, or why it couldn't be signed.
            if gen == accountGeneration { devicesError = ApprovalReadiness.notDone(error, what: what, unconfirmedWords: Words.Approval.cancelled) }
            return false
        }
        guard gen == accountGeneration else { return false }
        do {
            try await kiff.removeDevice(prepared, signatureHeader: "t=\(signedAt),v1=\(signature)")
        } catch {
            guard gen == accountGeneration else { return false }
            devicesError = Words.Common.didntGoThrough(what: "\(what)", why: "\(error.localizedDescription)")
            return false
        }
        await refreshDevices()
        return true
    }

    // MARK: Chrome (docs/chrome.md)

    /// The Chromes paired to the account, or nil while planque doesn't offer them (its route answers 404): then Account
    /// shows no Chrome row. planque's own switch decides, never the app.
    @Published private(set) var chromes: [PlanqueClient.Chrome]?
    @Published private(set) var chromesError: String?

    /// The pictures kept for a taf Activity row's Chrome steps, by its operation (`RecordEntry.proposalID`): none on any failure,
    /// so a row that is not a Chrome step, or a planque that keeps none, shows nothing.
    func chromeShots(op: String) async -> [PlanqueClient.ChromeShotRef] {
        guard mode == .kiff, planqueReads, sessionHasKey, let tenant = kiffTenant else { return [] }
        let gen = accountGeneration
        let signer = self.signer
        planque.tenant = tenant
        planque.signer = { try signer.signConfirmed($0) }
        defer { planque.signer = nil }
        let shots = (try? await planque.chromeShots(op: op)) ?? []
        return gen == accountGeneration ? shots : []
    }

    /// The picture kept before one Chrome step: nil when none is kept; an error when planque can't be reached or the
    /// picture doesn't check out.
    func chromeScreenshot(step: String) async throws -> PlanqueClient.ChromeScreenshot? {
        guard mode == .kiff, planqueReads, sessionHasKey, let tenant = kiffTenant else { return nil }
        let signer = self.signer
        planque.tenant = tenant
        planque.signer = { try signer.signConfirmed($0) }
        defer { planque.signer = nil }
        return try await planque.chromeScreenshot(step: step)
    }

    func refreshChromes() async {
        guard mode == .kiff, planqueReads, sessionHasKey, let tenant = kiffTenant else { chromes = nil; return }
        let gen = accountGeneration
        let signer = self.signer
        planque.tenant = tenant
        planque.signer = { try signer.signConfirmed($0) }
        defer { planque.signer = nil }
        do {
            let list = try await planque.chromes()
            guard gen == accountGeneration else { return }
            chromes = list
            chromesError = nil
        } catch PlanqueClient.PlanqueError.server(404, _, _) {
            guard gen == accountGeneration else { return }
            chromes = nil
        } catch {
            guard gen == accountGeneration else { return }
            chromesError = Words.Chrome.notLoaded(why: "\(error.localizedDescription)")
        }
    }

    /// A pairing this phone opened, with the secret only it holds: the code the owner types into Chrome is
    /// `lookup-secret`, and the secret never leaves the phone.
    struct ChromePairingInProgress: Equatable {
        let pairing: String
        let lookup: String
        let secret: String
        /// A code Chrome showed and this phone claimed (docs/chrome.md, "Pairing by QR"), whose proofs also bind the lookup.
        var qr = false
        var code: String { ChromePairing.code(lookup: lookup, secret: secret) }

        /// Whether `proof` is the extension's own over `key` and its offer, under this pairing's secret (and lookup, for a
        /// code Chrome showed).
        func extensionProofHolds(key: Data, proof: String, kiffOffer: String) -> Bool {
            qr ? ChromePairing.QR.extensionProofHolds(ChromePairing.QR.Code(lookup: lookup, secret: secret), chromeKey: key, proof: proof, kiffOffer: kiffOffer)
                : ChromePairing.extensionProofHolds(secret: secret, key: key, proof: proof, kiffOffer: kiffOffer)
        }

        /// This phone's proof of its key and the extension's: the form for a code Chrome showed binds the lookup too.
        func phoneProof(phoneKey: Data, chromeKey: Data) -> String {
            qr ? ChromePairing.QR.phoneProof(ChromePairing.QR.Code(lookup: lookup, secret: secret), phoneKey: phoneKey, chromeKey: chromeKey)
                : ChromePairing.phoneProof(secret: secret, phoneKey: phoneKey, chromeKey: chromeKey)
        }
    }

    /// A pairing claimed from a code Chrome showed, whose extension proved its key: the match code to ask the owner about,
    /// and the offer.
    struct ChromeQRClaimed: Equatable {
        let pairing: ChromePairingInProgress
        let offer: PlanqueClient.ChromeOffer
        let match: String
    }

    /// What a code Chrome showed led to: the match question, or why not.
    enum ChromeQROutcome: Equatable {
        case claimed(ChromeQRClaimed)
        /// The text isn't a pairing code of ours (a URL, another version, a typo).
        case notACode
        /// No Chrome shows that code now (expired, or claimed already).
        case gone
        /// The extension's proof didn't hold: nothing was paired.
        case proofFailed
        case failed(String)
    }

    /// Claims the pairing a Chrome shows, from its typed code or a QR's text (docs/chrome.md, "Pairing by QR"), as Android's
    /// `claimChromeQr`. First the Chrome behind the code is read, claiming nothing, and its proof checked under the code's
    /// secret, which planque never sees, so planque can't swap the key unseen. Then the claim, with this phone's proof over
    /// that key; the claim's offer must be the Chrome that was read, byte for byte, or the pairing ends. Only then is the
    /// match code worked out, for the owner to compare with the side panel's before Face ID.
    func claimChromeQR(_ text: String, typed: Bool) async -> ChromeQROutcome {
        guard let code = typed ? ChromePairing.QR.code(typed: String(text.prefix(40))) : ChromePairing.QR.code(qr: text) else { return .notACode }
        guard mode == .kiff, planqueReads, sessionHasKey, let tenant = kiffTenant else { return .failed(Words.Error.ours) }
        // Only the approval key pairs a Chrome, as with the phone's own code.
        let phoneKey = signer.approvalPublicKeyDER
        guard !phoneKey.isEmpty else { return .failed(Words.Approval.viewOnly) }
        // A device planque lists the account to that never set itself up (an iPad signed in after the phone did) is set up
        // first, behind its own Face ID, as a connection's approval sets it up: planque's writes stay behind enrolment.
        if !planqueReady {
            guard await enrolThisPhone(tenant: tenant) else { return .failed(quietStop ?? lastError ?? Words.Error.ours) }
        }
        let signer = self.signer
        planque.tenant = tenant
        planque.signer = { try signer.signConfirmed($0) }
        defer { planque.signer = nil }
        func failed(_ error: Error) -> ChromeQROutcome {
            if let e = error as? PlanqueClient.PlanqueError, case .server(404, _, _) = e { return .gone }
            return .failed("\(error.localizedDescription)")
        }
        let read: PlanqueClient.ChromeOffer
        do { read = try await planque.readStartedChrome(lookup: code.lookup) } catch { return failed(error) }
        let unclaimed = ChromePairingInProgress(pairing: "", lookup: code.lookup, secret: code.secret, qr: true)
        guard let chromeKey = ChromePairing.base64URLDecoded(read.key),
              unclaimed.extensionProofHolds(key: chromeKey, proof: read.proof, kiffOffer: read.kiffOffer),
              Self.chromeKIFFDevice(read) != nil else { return .proofFailed }
        let claimed: PlanqueClient.ChromePairingClaimed
        do {
            claimed = try await routineInWindow(Words.Chrome.pair) {
                try await planque.claimChromePairing(lookup: code.lookup, phoneKey: ChromePairing.base64URL(phoneKey),
                                                     phoneProof: unclaimed.phoneProof(phoneKey: phoneKey, chromeKey: chromeKey))
            }
        } catch {
            return failed(error)
        }
        let p = ChromePairingInProgress(pairing: claimed.pairing, lookup: code.lookup, secret: code.secret, qr: true)
        guard let offer = claimed.state.offer, offer.key == read.key, offer.proof == read.proof, offer.kiffOffer == read.kiffOffer else {
            try? await planque.cancelChromePairing(p.pairing)
            return .proofFailed
        }
        return .claimed(ChromeQRClaimed(pairing: p, offer: offer, match: ChromePairing.QR.matchCode(code, chromeKey: chromeKey, phoneKey: phoneKey)))
    }

    /// Ends a claimed pairing from a code Chrome showed: the owner said the codes differ, or left before confirming. Best
    /// effort; it ends on planque by itself too.
    func cancelChromeQR(_ p: ChromePairingInProgress) async {
        guard p.qr, let tenant = kiffTenant else { return }
        let signer = self.signer
        planque.tenant = tenant
        planque.signer = { try signer.signConfirmed($0) }
        defer { planque.signer = nil }
        try? await planque.cancelChromePairing(p.pairing)
    }

    func openChromePairing() async -> ChromePairingInProgress? {
        guard mode == .kiff, planqueReads, sessionHasKey, let tenant = kiffTenant else { return nil }
        // Only the approval key pairs a Chrome: the extension later opens a sealed sign-in only on that key's release, and
        // only that key checks the Face ID itself. A phone without one says so, as Android does.
        guard !signer.approvalPublicKeyDER.isEmpty else {
            chromesError = Words.Chrome.pairNotStarted(why: Words.Approval.viewOnly)
            return nil
        }
        // Set up first where this device never was (as `claimChromeQR`): a declined Face ID stops quietly.
        if !planqueReady {
            guard await enrolThisPhone(tenant: tenant) else {
                chromesError = lastError.map { Words.Chrome.pairNotStarted(why: $0) }
                return nil
            }
        }
        let signer = self.signer
        planque.tenant = tenant
        planque.signer = { try signer.signConfirmed($0) }
        defer { planque.signer = nil }
        do {
            let opened = try await routineInWindow(Words.Chrome.pair) { try await planque.openChromePairing() }
            return ChromePairingInProgress(pairing: opened.pairing, lookup: opened.lookup, secret: ChromePairing.newSecret())
        } catch {
            chromesError = Words.Chrome.pairNotStarted(why: "\(error.localizedDescription)")
            return nil
        }
    }

    /// What became of a pairing: still waiting for the extension, an offer whose proof holds (only then is it shown to
    /// the owner), or over.
    enum ChromePairingStep: Equatable {
        case waiting
        case offered(PlanqueClient.ChromeOffer)
        case refused
        case expired
    }

    func chromePairingStep(_ p: ChromePairingInProgress) async -> ChromePairingStep {
        guard let tenant = kiffTenant else { return .expired }
        let signer = self.signer
        planque.tenant = tenant
        planque.signer = { try signer.signConfirmed($0) }
        defer { planque.signer = nil }
        let state: PlanqueClient.ChromePairingState
        do { state = try await planque.chromePairing(p.pairing) } catch PlanqueClient.PlanqueError.server(404, _, _) {
            return .expired
        } catch {
            return .waiting
        }
        switch state.status {
        case "waiting_for_phone":
            // Another extension that used the lookup can't prove its key: it doesn't have the secret.
            guard let offer = state.offer, let key = ChromePairing.base64URLDecoded(offer.key),
                  p.extensionProofHolds(key: key, proof: offer.proof, kiffOffer: offer.kiffOffer),
                  Self.chromeKIFFDevice(offer) != nil else { return .refused }
            return .offered(offer)
        case "contested", "confirmed":
            // Another Chrome posted on this code (planque spends it), or it's confirmed already, not by this sheet.
            return .refused
        default:
            return .waiting
        }
    }

    /// Confirms the pairing behind Face ID or Touch ID naming the Chrome: the approval key, and only it, signs this phone's proof and
    /// the extension's key under the secret, and the extension later checks that signature itself. False when it didn't
    /// go through.
    /// This phone's approval public key (SPKI DER), which verifies the signatures it made at approval.
    var approvalPublicKey: Data { signer.approvalPublicKeyDER }

    func confirmChrome(_ p: ChromePairingInProgress, offer: PlanqueClient.ChromeOffer, name typed: String,
                       replacing old: PlanqueClient.Chrome? = nil, shown: [ChromePairing.Carried] = []) async -> Bool {
        guard mode == .kiff, planqueReady, sessionHasKey, let tenant = kiffTenant,
              let chromeKey = ChromePairing.base64URLDecoded(offer.key),
              p.extensionProofHolds(key: chromeKey, proof: offer.proof, kiffOffer: offer.kiffOffer),
              let kiffDevice = Self.chromeKIFFDevice(offer) else { return false }
        let gen = accountGeneration
        let name = ChromePairing.name(typed, browser: Words.Chrome.browserOn(browser: offer.browser, system: offer.os))
        let phoneKey = signer.approvalPublicKeyDER
        guard !phoneKey.isEmpty else { return false }
        var confirmation = ChromePairing.confirmation(secret: p.secret, chromeKey: chromeKey, name: name, phoneKey: phoneKey)
        // A code Chrome showed: this phone's proof is the one that binds the lookup too, as the claim's was.
        if p.qr {
            confirmation = ChromePairing.Confirmation(chromeKeySHA256: confirmation.chromeKeySHA256, name: confirmation.name,
                                                      phoneKey: confirmation.phoneKey, phoneProof: p.phoneProof(phoneKey: phoneKey, chromeKey: chromeKey))
        }
        // Replacing a Chrome ("Your Chrome" 1): the connections on it move, read again just now so the owner signs what is live,
        // and the fingerprint signs them inside the pairing the extension checks. With nothing chosen, nothing moves.
        if let picked = old {
            // The Chrome's own list (planque's `connections`) and the grants (their signatures) are both read again, so what is carried
            // is what is live now. It's signed only if it's exactly what the owner was shown (`shown`): if a connection ended or the
            // Chrome went meanwhile, nothing is signed, and the sheet says so over the new list, to pair again on. A read that failed
            // signs nothing either, since the list is no longer known to be live (as Android's `confirmChrome`).
            await refreshChromes()
            guard chromesError == nil else { return false }
            guard await refreshConnections() else {
                chromesError = Words.Chrome.notLoaded(why: connectionsReadError ?? Words.Chrome.replaceChanged)
                return false
            }
            guard let live = chromes?.first(where: { $0.id == picked.id }) else {
                chromesError = Words.Chrome.replaceChanged
                return false
            }
            let carried = ChromeReplace.carried(from: live, in: grants, phoneKey: phoneKey)
            guard carried == shown else {
                chromesError = Words.Chrome.replaceChanged
                return false
            }
            confirmation.replaces = live.id
            if !carried.isEmpty { confirmation.carried = carried }
        }
        let reason = Words.Chrome.pairPrompt(name: name)
        // One signature for both acts where the extension checks it ("Your Chrome" 5): the pairing it verifies and its KIFF
        // device, under one `kiff.requests.v1`. Only on its proof under the code's secret, so planque can't turn it on. Else
        // the two signatures an older extension expects, under the same Face ID.
        if let kiffDevice, offer.oneTouch,
           ChromePairing.oneTouchProofHolds(secret: p.secret, key: chromeKey, proof: offer.oneTouchProof, kiffOffer: offer.kiffOffer) {
            guard await pairChromeOneTouch(p, &confirmation, device: kiffDevice, reason: reason, tenant: tenant, gen: gen) else { return false }
        } else {
            guard await pairChromeTwice(p, &confirmation, device: kiffDevice, reason: reason, tenant: tenant, gen: gen) else { return false }
        }
        let signer = self.signer
        planque.tenant = tenant
        planque.signer = { try signer.signConfirmed($0) }
        defer { planque.signer = nil }
        do {
            _ = try await routineInWindow { try await planque.confirmChromePairing(p.pairing, confirmation) }
        } catch {
            chromesError = Words.Common.didntGoThrough(what: "\(reason)", why: "\(error.localizedDescription)")
            return false
        }
        await refreshChromes()
        return true
    }

    /// The pairing under one signature ("Your Chrome" 5): the approval key signs `kiff.requests.v1` once, behind one Face ID,
    /// over the SHA-256 of the pairing bytes the extension checks and of KIFF's `kiff.request.v1` for the extension's
    /// view-only device, with one `signed_at`. KIFF gets its request with that signature and the pairing's hash (`v3`,
    /// `with=`); planque's confirm carries the same signature as `phone_sig` (raw r‖s), with the account, `signed_at` and KIFF's
    /// hash, which the extension rebuilds it from. KIFF's device goes first, as with two signatures: a Chrome is never
    /// confirmed without the device it reads and chats as. As Android's `confirmChromeOneTouch`.
    private func pairChromeOneTouch(_ p: ChromePairingInProgress, _ confirmation: inout ChromePairing.Confirmation, device: PairingRequest,
                                    reason: String, tenant: String, gen: Int) async -> Bool {
        kiff.tenant = tenant
        let signedAt = SigningTime.next()
        let prepared: KIFFClient.Prepared
        let pairHash: String
        let signature: String
        do {
            prepared = try kiff.preparePairing(device, signedAt: signedAt)
            pairHash = RequestsTogether.hash(try ChromePairing.signedBytes(pairing: p.pairing, confirmation))
            let kiffHash = RequestsTogether.hash(prepared.message)
            signature = try await signer.signApproval(RequestsTogether.message(tenant: tenant, signedAt: signedAt, pairHash, kiffHash), reason: reason)
            confirmation.phoneSig = try ChromePairing.rawSignature(fromDER: signature)
            confirmation.tenant = tenant
            confirmation.signedAt = signedAt
            confirmation.kiffRequestSHA256 = kiffHash
        } catch {
            if gen == accountGeneration { chromesError = ApprovalReadiness.notDone(error, what: reason, unconfirmedWords: Words.Approval.cancelled) }
            return false
        }
        guard gen == accountGeneration else { return false }
        do {
            _ = try await kiff.approvePairing(prepared, signatureHeader: RequestsTogether.header(signedAt: signedAt, signature: signature, with: pairHash))
        } catch KIFFClient.KIFFError.server(_, let message, let why) {
            chromesError = Self.pairingRefusal(message: message, reason: why)
            return false
        } catch {
            chromesError = Words.Common.didntGoThrough(what: "\(reason)", why: "\(error.localizedDescription)")
            return false
        }
        return gen == accountGeneration
    }

    /// The pairing as an extension that predates one signature expects it: the approval key signs the pairing behind Face ID,
    /// then, under that same Face ID, KIFF's request for the extension's view-only device, when it offered one.
    private func pairChromeTwice(_ p: ChromePairingInProgress, _ confirmation: inout ChromePairing.Confirmation, device kiffDevice: PairingRequest?,
                                 reason: String, tenant: String, gen: Int) async -> Bool {
        do {
            let bytes = try ChromePairing.signedBytes(pairing: p.pairing, confirmation)
            let der = try await signer.signApproval(bytes, reason: reason)
            confirmation.phoneSig = try ChromePairing.rawSignature(fromDER: der)
        } catch {
            if gen == accountGeneration { chromesError = ApprovalReadiness.notDone(error, what: reason, unconfirmedWords: Words.Approval.cancelled) }
            return false
        }
        guard gen == accountGeneration else { return false }
        // The same Face ID pairs its view-only KIFF device, as Add a device pairs a computer: KIFF's pairing first, so a
        // Chrome is never confirmed without the device it reads and chats as.
        if let kiffDevice {
            kiff.tenant = tenant
            let signedAt = SigningTime.next()
            do {
                let prepared = try kiff.preparePairing(kiffDevice, signedAt: signedAt)
                let signature = try signer.signApprovalConfirmed(prepared.message)
                _ = try await kiff.approvePairing(prepared, signatureHeader: "t=\(signedAt),v1=\(signature)")
            } catch KIFFClient.KIFFError.server(_, let message, let why) {
                chromesError = Self.pairingRefusal(message: message, reason: why)
                return false
            } catch {
                chromesError = Words.Common.didntGoThrough(what: "\(reason)", why: "\(error.localizedDescription)")
                return false
            }
        }
        return gen == accountGeneration
    }

    /// The KIFF device an extension's offer carries, when it carries one: only a view-only browser extension, as KIFF reads
    /// it. `.some(nil)` for an offer with none (an older extension); nil for one that isn't that.
    static func chromeKIFFDevice(_ offer: PlanqueClient.ChromeOffer) -> PairingRequest?? {
        guard !offer.kiffOffer.isEmpty else { return .some(nil) }
        guard case .success(let request) = PairingRequest.read(offer.kiffOffer), request.platform == "chrome",
              request.kind == "extension", request.softwareKey else { return nil }
        return .some(request)
    }

    /// Unpairs a Chrome: planque deletes its key at once, and the extension wipes itself at its next connect. Removing
    /// takes power away, so this phone's own signature is enough.
    func removeChrome(_ chrome: PlanqueClient.Chrome) async {
        guard mode == .kiff, planqueReads, sessionHasKey, let tenant = kiffTenant else { return }
        // Another account while the set-up's Face ID was up: nothing is written, never under the old tenant.
        let setUpGen = accountGeneration
        guard await setUpForWrite(tenant: tenant) else {
            chromesError = lastError.map { Words.Common.didntGoThrough(what: "\(Words.Chrome.removeNamed(name: chrome.shownName))", why: "\($0)") }
            return
        }
        guard setUpGen == accountGeneration else { return }
        let signer = self.signer
        planque.tenant = tenant
        planque.signer = { try signer.signConfirmed($0) }
        defer { planque.signer = nil }
        do { try await planque.removeChrome(chrome.id) } catch {
            chromesError = Words.Common.didntGoThrough(what: "\(Words.Chrome.removeNamed(name: chrome.shownName))", why: "\(error.localizedDescription)")
            return
        }
        await refreshChromes()
    }

    /// Moves a browser connection to another paired Chrome ("Your Chrome" 2): where planque offers the move, and its sites verify under
    /// this phone's own signature, the phone signs those sites for that Chrome under one Face ID (`ChromePairing.switchBytes`), then planque's `PUT …/grants/{grant}/chrome` moves it. Its sites
    /// and Card stay. Says why when it didn't go through (`chromesError`); true when planque moved it.
    func switchChrome(_ grant: PlanqueClient.Grant, to chrome: PlanqueClient.Chrome) async -> Bool {
        guard mode == .kiff, planqueReads, sessionHasKey, let tenant = kiffTenant, ChromeSwitch.action(of: grant) != nil else { return false }
        if approvalViewOnly { chromesError = approvalKeyLostWords; return false }
        chromesError = nil
        let signer = self.signer
        // The sites signed again are the ones this phone's own signature verifies for the Chrome it uses now, never what planque says.
        guard let sites = ChromeSwitch.signedSites(of: grant, phoneKey: signer.approvalPublicKeyDER) else {
            chromesError = Words.Common.didntGoThrough(what: "\(Words.Chrome.switchPrompt(name: chrome.shownName))",
                                                       why: "\(PlanqueClient.PlanqueError.digestMismatch.localizedDescription)")
            return false
        }
        // Set up only once the move can be signed here: the sites verify under this device's own key. The account is the one
        // read before the set-up's Face ID: another one since signs and writes nothing.
        let gen = accountGeneration
        guard await setUpForWrite(tenant: tenant) else {
            chromesError = lastError.map { Words.Common.didntGoThrough(what: "\(Words.Chrome.switchPrompt(name: chrome.shownName))", why: "\($0)") }
            return false
        }
        guard gen == accountGeneration else { return false }
        let reason = Words.Chrome.switchPrompt(name: chrome.shownName)
        let signature: String
        do {
            let der = try await signer.signApproval(try ChromePairing.switchBytes(to: chrome.id, grant: grant.id, sites: sites), reason: reason)
            signature = try ChromePairing.rawSignature(fromDER: der)
        } catch {
            if gen == accountGeneration { chromesError = ApprovalReadiness.notDone(error, what: reason, unconfirmedWords: Words.Approval.cancelled) }
            return false
        }
        guard gen == accountGeneration else { return false }
        planque.tenant = tenant
        planque.signer = { try signer.signConfirmed($0) }
        defer { planque.signer = nil }
        do {
            try await routineInWindow { try await planque.switchChrome(grant: grant.id, to: chrome.id, sitesSignature: signature) }
        } catch {
            chromesError = Words.Common.didntGoThrough(what: "\(reason)", why: "\(error.localizedDescription)")
            return false
        }
        chromesError = nil
        await refreshChromes()
        await refreshConnections()
        return true
    }

    // MARK: Passkeys

    /// The account's passkeys, as KIFF lists them, and why they couldn't be read.
    @Published private(set) var passkeys: [KIFFClient.Passkey] = []
    @Published private(set) var passkeysError: String?

    /// Whether this person may add a passkey to the account: an owner or admin, on a session that approves.
    var canAddPasskey: Bool {
        mode == .kiff && sessionHasApprovalKey && !approvalViewOnly && ["owner", "admin"].contains(me?.role ?? "")
    }

    /// Each read of the passkeys takes the next number, and so does a removal: only the newest read's list is
    /// kept, so a read that started before a Remove never brings the removed passkey back.
    private var passkeysRead = 0

    func refreshPasskeys() async {
        guard mode == .kiff else { return }
        let gen = accountGeneration
        passkeysRead += 1
        let read = passkeysRead
        do {
            let list = try await kiff.passkeys()
            guard gen == accountGeneration, read == passkeysRead else { return }
            passkeys = list
            passkeysError = nil
        } catch {
            guard gen == accountGeneration, read == passkeysRead else { return }
            passkeysError = Words.Settings.Devices.passkeysNotLoaded(why: "\(error.localizedDescription)")
        }
    }

    /// Whether removing `passkey` leaves no passkey that can approve: every one KIFF lists approves, a
    /// computer's own included (KIFF drops a computer's with the computer). Then Remove warns first
    /// (`settings.devices.passkey_remove_last`). As Windows' count.
    /// Passkeys are told apart by KIFF's id, or for a computer's own by its device, so a name changed while
    /// the dialog is open still finds the same one.
    nonisolated static func removesLastPasskey(_ passkey: KIFFClient.Passkey, among passkeys: [KIFFClient.Passkey]) -> Bool {
        !passkeys.contains { !$0.isSamePasskey(as: passkey) }
    }

    /// How adding a passkey ended. The view says each in its words.
    enum PasskeyOutcome: Equatable {
        case added
        /// The same passkey is registered already (`409 passkey_registered`): done, not a failure.
        case alreadyThere
        /// The person closed the platform's sheet: nothing was made or sent.
        case cancelled
        /// A name KIFF wouldn't take: 1 to 64 characters, no control character.
        case badName
        /// Not an owner or admin, or a session that doesn't approve.
        case notAllowed
        /// The platform couldn't make one: nothing was sent.
        case failed(String)
        /// The platform made a passkey, but KIFF didn't register it: why, nil when the person cancelled the
        /// approval's Face ID. The passkey stays in their Passwords for kiff.dev, where KIFF never trusts it,
        /// so the view says they can remove it there. It can't be ordered away: the body needs its bytes.
        case notRegistered(String?)
        /// KIFF took longer than its ten minutes from `issued_at` (`400 registration_invalid`, `issued_at`):
        /// the platform's sheet stayed open too long. Try again; the one made is left as `notRegistered` says.
        case tooSlow
    }

    /// Adds a passkey for the account at kiff.dev (KIFF's pairing contract, "Registering one"). The platform
    /// makes it, asking Face ID or Touch ID itself. Then this session's approval key signs its registration
    /// behind Face ID again, saying `reason`, never inside a window, and KIFF checks the creation's own
    /// bytes. `409 passkey_registered` is the same passkey again: done.
    func addPasskey(name: String, reason: String) async -> PasskeyOutcome {
        guard canAddPasskey, let tenant = kiffTenant, let me else { return .notAllowed }
        guard let named = PasskeyRegistration.name(name) else { return .badName }
        let gen = accountGeneration
        let issuedAt = PasskeyRegistration.issuedAt(clock())
        let made: MadePasskey
        do {
            made = try await passkeyMaker.create(challenge: PasskeyRegistration.challenge(tenant: tenant, subject: me.subject, issuedAt: issuedAt),
                                                 userName: me.email ?? me.subject, userID: PasskeyRegistration.userID(subject: me.subject))
        } catch PasskeyMaker.MakeError.cancelled {
            return .cancelled
        } catch {
            return .failed("\(error.localizedDescription)")
        }
        guard gen == accountGeneration else { return .cancelled }
        guard let body = PasskeyRegistration.body(name: named, issuedAt: issuedAt, clientDataJSON: made.clientDataJSON,
                                                  attestationObject: made.attestationObject) else { return .badName }
        kiff.tenant = tenant
        let signedAt = SigningTime.next()
        let prepared: KIFFClient.Prepared
        let signature: String
        do {
            prepared = try kiff.preparePasskeyRegistration(body, signedAt: signedAt)
        } catch {
            return .notRegistered("\(error.localizedDescription)")
        }
        do {
            signature = try await signer.signApproval(prepared.message, reason: reason)
        } catch {
            // Only the person's own cancel reads as one; a key that couldn't sign says why.
            return .notRegistered(ApprovalReadiness.cancelled(error) == nil ? "\(error.localizedDescription)" : nil)
        }
        guard gen == accountGeneration else { return .cancelled }
        do {
            _ = try await kiff.registerPasskey(prepared, signatureHeader: "t=\(signedAt),v1=\(signature)")
        } catch KIFFClient.KIFFError.server(409, "passkey_registered", _) {
            await refreshPasskeys()
            return .alreadyThere
        } catch KIFFClient.KIFFError.server(403, _, _) {
            return .notAllowed
        } catch KIFFClient.KIFFError.server(400, "registration_invalid", "issued_at") {
            return .tooSlow
        } catch {
            return .notRegistered("\(error.localizedDescription)")
        }
        await refreshPasskeys()
        return .added
    }

    /// Removes one of the account's passkeys: the approval key signs it behind Face ID, saying `reason`,
    /// never the device key alone. A computer's own passkey goes with its computer and isn't removed here.
    func removePasskey(_ passkey: KIFFClient.Passkey, reason: String) async -> Bool {
        guard mode == .kiff, let tenant = kiffTenant, passkey.removable, let id = passkey.passkeyID else { return false }
        let gen = accountGeneration
        kiff.tenant = tenant
        let before = Set(devices.map(\.id))
        let signedAt = SigningTime.next()
        let prepared: KIFFClient.Prepared
        let signature: String
        do {
            prepared = try kiff.preparePasskeyRemoval(id, signedAt: signedAt)
            signature = try await signer.signApproval(prepared.message, reason: reason)
        } catch {
            // A closed prompt says it wasn't confirmed; a key that couldn't sign says why.
            if gen == accountGeneration { passkeysError = ApprovalReadiness.notDone(error, what: reason, unconfirmedWords: Words.Approval.cancelled) }
            return false
        }
        guard gen == accountGeneration else { return false }
        do {
            try await kiff.removePasskey(prepared, signatureHeader: "t=\(signedAt),v1=\(signature)")
        } catch {
            guard gen == accountGeneration else { return false }
            passkeysError = Words.Common.didntGoThrough(what: "\(reason)", why: "\(error.localizedDescription)")
            return false
        }
        // A read already on its way may have started before the removal: it's dropped, and the list read again.
        passkeysRead += 1
        passkeys.removeAll { $0.passkeyID == id }
        await refreshPasskeys()
        return true
    }

    /// How a computer's pairing ended: paired (what to say), refused (why), or not sent (Face ID cancelled).
    enum PairingOutcome: Equatable {
        case paired(String)
        case failed(String)
        case cancelled
    }

    /// Pairs a computer (KIFF's pairing contract §5.3): the approval key signs `POST /v1/me/pairings` with the
    /// QR's fields, behind Face ID or Touch ID naming the computer, never inside a window. Then KIFF's code
    /// is shown beside the one the person checked, and Devices is read again.
    func pairComputer(_ request: PairingRequest) async -> PairingOutcome {
        guard mode == .kiff, let tenant = kiffTenant else { return .failed(Words.Error.signInFirstOnDevice(device: "\(ThisDevice.kind)")) }
        let gen = accountGeneration
        kiff.tenant = tenant
        let before = Set(devices.map(\.id))
        let signedAt = SigningTime.next()
        let prepared: KIFFClient.Prepared
        let signature: String
        do {
            prepared = try kiff.preparePairing(request, signedAt: signedAt)
            signature = try await signer.signApproval(prepared.message, reason: Words.Settings.Devices.pairPrompt(device: request.name))
        } catch { return .cancelled }
        guard gen == accountGeneration else { return .cancelled }
        do {
            let pairing = try await kiff.approvePairing(prepared, signatureHeader: "t=\(signedAt),v1=\(signature)")
            guard gen == accountGeneration else { return .cancelled }
            await refreshDevices()
            followPairedDevice(before: before)
            return .paired(Self.pairedWords(request, kiffCode: pairing.code))
        } catch KIFFClient.KIFFError.server(_, let message, let reason) {
            return .failed(Self.pairingRefusal(message: message, reason: reason))
        } catch {
            return .failed(Words.Common.didntGoThrough(what: "\(Words.Settings.Devices.pairNamed(device: request.name))", why: "\(error.localizedDescription)"))
        }
    }

    /// How many times Devices is read again after a pairing until the new device is listed, one every
    /// `pairFollowNanoseconds`: 30 seconds in all, as Android's `PAIR_FOLLOW_TRIES`.
    nonisolated static let pairFollowReads = 10
    /// The wait between those reads, as a task's sleep: shorter in tests.
    var pairFollowNanoseconds: UInt64 = 3_000_000_000
    /// The reads after a pairing; a new pairing replaces them.
    private(set) var pairFollow: Task<Void, Never>?

    /// After a pairing, Devices is read again until KIFF lists a device it didn't before (`before`): the
    /// computer finishes its own half after the phone's yes, so the read right after it can come too soon.
    /// At most `pairFollowReads` times, for this account only. Whether the device is there is KIFF's list's
    /// to say; the phone only reads it again. As Android's `followPairedDevice` (tafs#1281).
    func followPairedDevice(before: Set<String>) {
        pairFollow?.cancel()
        let gen = accountGeneration
        let wait = pairFollowNanoseconds
        pairFollow = Task { [weak self] in
            for _ in 0..<Self.pairFollowReads {
                guard let self, gen == self.accountGeneration, !self.devices.contains(where: { !before.contains($0.id) }) else { return }
                try? await Task.sleep(nanoseconds: wait)
                guard !Task.isCancelled else { return }
                await self.refreshDevices()
            }
        }
    }

    /// Paired: the code KIFF worked out is the one checked, or the person is told it isn't, and to sign
    /// the computer out if it isn't theirs.
    static func pairedWords(_ request: PairingRequest, kiffCode: String) -> String {
        let shown = request.checkCode
        return kiffCode == shown ? Words.Settings.Devices.pairDone(device: request.name, code: shown)
            : Words.Settings.Devices.pairCodeDiffers(device: request.name, kiff: kiffCode, shown: shown)
    }

    /// A refused pairing in KIFF's words when it sent them; the app's own only where it sent none.
    static func pairingRefusal(message: String, reason: String?) -> String {
        if let reason, message != reason { return message }
        switch reason {
        case "pairing_expired": return Words.Settings.Devices.pairExpired
        case "pairing_used": return Words.Settings.Devices.pairUsed
        case "key_registered": return Words.Settings.Devices.pairKeyRegistered
        case "invalid_pairing": return Words.Settings.Devices.pairInvalid
        default: return message
        }
    }

    /// Makes one change to groups or sharing, behind Face ID as KIFF asks of a phone, then
    /// reads them again. `what` is said at the prompt. False when it didn't go through.
    @discardableResult
    func changePeople(_ what: String, _ change: @MainActor (KIFFClient) async throws -> Void) async -> Bool {
        guard mode == .kiff, let tenant = kiffTenant else { return false }
        let gen = accountGeneration
        peopleError = nil
        do { _ = try await signer.sign(Data("tafs.people.v1|\(tenant)|\(what)".utf8), reason: what, grants: true) } catch { return false }
        guard gen == accountGeneration else { return false }
        let signer = self.signer
        kiff.tenant = tenant
        kiff.setupSigner = { try signer.signConfirmed($0) }
        defer { kiff.setupSigner = nil }
        do {
            try await change(kiff)
        } catch {
            guard gen == accountGeneration else { return false }
            // Read again first: a reread that works clears the error, so the reason is set
            // after it, or the owner never sees why the change failed.
            await refreshPeople()
            guard gen == accountGeneration else { return false }
            peopleError = Words.Common.didntGoThrough(what: "\(what)", why: "\(error.localizedDescription)")
            return false
        }
        await refreshPeople()
        return true
    }

    /// Why the last sign-out didn't happen: KIFF didn't end this session.
    @Published var signOutError: String?
    /// Sign-out stopped: this device's push token couldn't be taken back from tafs cloud, even after trying again, so it
    /// may still get this account's alerts. Why, in the error's words; the person then tries again or signs out anyway
    /// (`askingAlertsStillOn`, `alert.still_on_after_sign_out.*`). The session is still there meanwhile.
    @Published var alertsStillOn: String?

    /// Takes this device's push token back from tafs cloud (`DELETE /v1/push/{token}`), tried three times, `wait(n)`
    /// before the n-th try again (1 s, then 2 s). A token tafs cloud doesn't hold is answered `{"removed": false}`, which
    /// counts as taken back: nothing is left on. Any error (offline, 5xx, a 401) is a failed try. Nil when taken back;
    /// else why the last try failed, so sign-out can ask before it goes on.
    static func takeBackPush(_ unregister: () async throws -> Void,
                             wait: (Int) async -> Void = { try? await Task.sleep(nanoseconds: UInt64($0) * 1_000_000_000) }) async -> String? {
        var why = ""
        for attempt in 0..<3 {
            if attempt > 0 { await wait(attempt) }
            do {
                try await unregister()
                return nil
            } catch {
                why = error.localizedDescription
            }
        }
        return why
    }

    /// Signs this device out: the session ends at KIFF first, so a device shown as signed out never
    /// holds a session KIFF still accepts. When KIFF doesn't confirm, nothing changes here and
    /// `signOutError` says so; false then. A session KIFF already ended (401) counts as ended.
    /// `anyway`: the person chose to sign out although this device's alerts couldn't be taken back (`alertsStillOn`).
    @discardableResult
    func signOut(anyway: Bool = false) async -> Bool {
        signOutError = nil
        alertsStillOn = nil
        await DriveSession.shared.stopAndWait("signed_out")
        if mode == .kiff {
            if alertsReady == true { UserDefaults.standard.set(true, forKey: alertsEnabledKey) }
            // Alerts are unregistered with the session, so before KIFF ends it; registered again
            // at once when KIFF doesn't, so a device still signed in never goes without them. A take-back that fails
            // is tried again; if it still fails, sign-out stops and asks (Try again, or Sign out anyway), before KIFF is
            // asked, so the session is still there: never dropped silently.
            if !anyway, let pushToken {
                let client = self.cloud
                if let why = await Self.takeBackPush({ try await client.unregisterPush(deviceToken: pushToken) }) {
                    alertsStillOn = why
                    return false
                }
            }
            do {
                try await kiff.signOut()
            } catch KIFFClient.KIFFError.unauthorized {
                // KIFF had already ended it.
            } catch {
                signOutError = Words.SignIn.notSignedOutDevice(why: "\(error.localizedDescription)", device: "\(ThisDevice.kind)")
                await syncPush()
                return false
            }
        }
        forgetSession()
        return true
    }

    /// Forgets this device's session and everything read with it, without asking KIFF: for a
    /// session KIFF has already ended (a 401, the account deleted), and after `signOut`.
    func forgetSession() {
        DriveSession.shared.stop("signed_out")
        Keychain.delete(Self.tokenAccount)
        // The watch keeps nothing of this account, and is told now, not at its next ask; the account's alerts go.
        PhoneWatchMark.ended()
        PhoneWatchMark.tellWatch(nil)
        PhoneWatchMark.removeAlerts()
        Keychain.delete(Self.tenantAccount)
        Keychain.delete(Self.keyedAccount)
        Keychain.delete(Self.approvalKeyedAccount)
        forgetApprovalKey()
        kiff.token = nil
        // KIFF ends this session's approval window at sign-out.
        forgetWindow()
        cloud.token = nil
        cloudTafs = [:]; halts = [:]; haltUnread = [:]
        chats = [:]; chatErrors = [:]; memories = [:]; memoryErrors = [:]; versions = [:]; versionErrors = [:]; openTrials = [:]; trialChats = [:]; trialErrors = [:]; cardlessTries = [:]; switches = [:]; trialChecks = [:]; checksNotMoved = [:]; changedVersionCards = [:]; staleVersionCards = [:]; versionsRead = []
        holderIDs = [:]
        doorModels = [:]; chatKnocks = [:]; works = [:]; tafItems = [:]; workErrors = [:]; sendingAgain = []; knobs = [:]; knobChanges = [:]; eventSubscriptionReceipts = [:]; eventApprovals = []; runNowWords = [:]
        listLoaded = false; listUnread = false
        remembered?.removeObject(forKey: Self.listKey)
        unfinishedRemovals = []
        doorsOffered = []
        grants = []; planqueReadFor = nil
        // A computer's asks are this account's: none is drawn or answered under the next one.
        asks = []; askFrames = [:]; askTogether = [:]; askUnchecked = []; askError = nil; notMeOutcome = nil
        connectApps = nil; connectStart = nil; connectAppsQuery = ""; connectAppsRequest = nil
        clearingRemoved = false; clearNote = nil
        grantsReadFor = []
        refusedRequests = []
        setupStream?.cancel(); setupStream = nil; setupLive = nil
        setupTaf = nil; coachTalkedFirst = false; dataExport = nil; dataExportOn = false; setupThread = SetupThread(); setupAwaiting = nil; setupDrafts = [:]; kindPicks = [:]; kindPreviews = [:]; kindPickWhy = [:]; reaskCards = [:]; reaskAsks = [:]; setupDraftErrors = [:]; answered = []; setupError = nil
        setupUnsent = []; setupBoxes = [:]; setupBoxMoves = [:]; setupFreshSent = nil; setupSendingFrom = [:]; cardNotes = [:]; setupSettled = []; setupEnded = nil; setupChat = nil; setupHanded = false; coachStart = nil; coachTools = nil; coachToolsAsked = false; coachToolsError = nil; setupFresh = false; setupChats = []; archivedSetupChats = []; chatDeleteWords = nil; setupSent = []; chatSent = [:]; recipes = nil; gallery = nil; suggestions = nil; suggestionsBusy = false; suggestionsError = nil; calendarState = nil; calendarRead = nil; calendarError = nil
        chatStreams.values.forEach { $0.cancel() }; chatStreams = [:]; chatStates = [:]; kiffAccount = nil; chatFiles = [:]; fileNotices = [:]; Self.removeOpenedFiles()
        usage = nil; offering = nil; offeringError = nil; usageError = nil; balance = nil; balanceError = nil; balanceStale = false; planMessage = nil; purchaseConfirm = nil; confirmReads = 0; credits = nil; previousCredits = nil; tafCredits = [:]; creditsError = nil; previousCreditsError = nil; tafCreditsError = [:]
        groups = []; people = []; access = [:]; peopleError = nil; peopleLastRead = nil; sharesByAgent = [:]; sharesLastRead = [:]
        knobReads.values.forEach { $0.cancel() }; knobReads = [:] // a dial read in flight is never shared with another account
        remembered?.removeObject(forKey: Self.settledKey) // nothing of the chats stays on the phone (docs/data.md)
        planque.deviceID = nil
        forgetAIConsent()
        voice.signedOut()
        // What waited for the internet was the account's that wrote it: it goes with it, never sent for another.
        waitingMessages = []; waitingCoach = []
        accountGeneration += 1
        kiffTenant = nil
        sessionHasKey = false
        alertsReady = nil
        canAnswerHolds = nil
        handoffInMemory = nil
        Keychain.delete(Self.alertHandoffAccount)
        store?.clear()
        chatPlanNeeded = [:]; setupPlanNeeded = nil
        tafs = []; listOrder = []; waitingWhenSettled = []; orderHasRecord = false; held = []; heldUnread = 0; heldReadState = .reading; asksUnread = false; record = []; recordReadState = .reading; decided = [:]; devices = []; unreachable = nil; retries = 0; retryingRefresh = false; retrying?.cancel()
        scriptPosition = [:]; templateOf = [:]
        mode = .signedOut
        notifyHeld()
    }

    // MARK: Alerts while tafs is closed

    /// A tab to show, asked for by a tapped alert; the root view shows it and clears this.
    @Published var requestedTab: Tab?
    /// A taf to select in the iPad's sidebar, asked for by "See it on…" (kiff/tafs#96); the
    /// split view selects it and clears this.
    @Published var requestedTaf: UUID?
    /// A taf's page to push on a compact width, asked for by a destination (`taf:<tafs cloud id>`, the
    /// brief's "Open the taf"): the phone's Home pushes it and clears this. A wide screen's sidebar
    /// selects it through `requestedTaf`. A route by name uses `requestedTafPage` instead.
    @Published var requestedTafPush: UUID?
    /// The iPad's sidebar is on screen: opening a trial, or ending one, selects its row there.
    /// Kept here as well as in the environment, which a sheet's or a pushed screen's work
    /// didn't always see: Start trying pushed the trial beside a sidebar still showing the
    /// taf (the 755 retest).
    var sidebarShown = false

    /// Usage, asked for by a tapped alert (a member's request for tasks, kiff/tafs#215): the
    /// root view shows it on its own screen and clears this.
    @Published var usageRequested = false
    /// The plans to choose, on their own screen (`SoloView`, the plan cards): from a no-plan prompt, and from Plan & usage's
    /// one row. The cards are drawn there and nowhere else.
    @Published var plansRequested = false

    /// Halt all, asked for by a tapped halt alert or by "Halt all tafs" when it couldn't
    /// finish without the app (kiff/tafs#210): the root view shows it on its own screen.
    @Published var haltRequested = false
    /// The taf whose halt alert was tapped: its own halt opens, not every taf's (kiff/tafs#236, item 21).
    @Published var haltRequestedTaf: UUID?

    /// A hold opened from its notification, with the answer chosen there (kiff/tafs#210):
    /// Needs you shows it and takes this. Approve is sent only once Face ID confirms it.
    struct HoldRequest: Equatable {
        let kiffID: String
        let answer: String?
    }
    @Published var requestedHold: HoldRequest?
    /// "Allow this from now on", open on a held call (docs/allow-from-now-on.md).
    @Published var allow: AllowSheet?

    /// The taf a question waits on, as this phone lists it (by tafs cloud's id); nil when it doesn't list that taf.
    func replyWaitingTaf(_ waiting: TafsCloud.ReplyWaiting) -> UUID? {
        cloudTafs.first(where: { $0.value.id == waiting.taf }).flatMap { holderIDs[$0.key] }
    }

    /// Needs you's Open on a taf's question, as Android's: the taf's page, on its chat, where the run waits and a reply goes
    /// to the question. A taf this phone doesn't list opens nothing.
    func openReplyWaiting(_ waiting: TafsCloud.ReplyWaiting) {
        guard let id = replyWaitingTaf(waiting) else { return }
        // As a route opens a taf's page (`openTaf`): Home pushes it, or the sidebar selects it, on the chat.
        requestedTab = .tafs
        requestedTafPage = TafPageRequest(taf: id, page: .chat)
    }

    /// Do it now on a question that ran out (`POST …/holds/{id}/again`): the person's own message to its taf, in a chat of its
    /// own, to do that one piece of work with what's true now. It answers nothing and approves nothing: KIFF decides each call
    /// anew. The row goes, and the taf's page opens on its chat. One tafs cloud says is over (409) goes too, in its words.
    func ranOutDoItNow(_ r: RanOut) async {
        ranOutErrors[r.id] = nil
        ranOutNote = nil
        let gen = accountGeneration
        do {
            _ = try await cloud.ranOutAgain(taf: r.taf.id, id: r.id)
            guard gen == accountGeneration else { return }
            ranOut.removeAll { $0.id == r.id }
            if let id = cloudTafs.first(where: { $0.value.id == r.taf.id }).flatMap({ holderIDs[$0.key] }) {
                requestedTab = .tafs
                requestedTafPage = TafPageRequest(taf: id, page: .chat)
                await loadChat(id)
            }
        } catch let e as TafsCloud.CloudError where e.code == "ran_out_over" {
            guard gen == accountGeneration else { return }
            ranOutOver(r, words: e.words)
        } catch {
            guard gen == accountGeneration else { return }
            ranOutErrors[r.id] = Words.Common.didntGoThrough(what: r.title, why: error.localizedDescription)
        }
    }

    /// Leave it on a question that ran out (`POST …/leave`): set aside, once for the whole account; the row goes. One tafs
    /// cloud says is over goes too.
    func ranOutLeave(_ r: RanOut) async {
        ranOutErrors[r.id] = nil
        ranOutNote = nil
        let gen = accountGeneration
        do {
            try await cloud.ranOutLeave(taf: r.taf.id, id: r.id)
            guard gen == accountGeneration else { return }
            ranOut.removeAll { $0.id == r.id }
        } catch let e as TafsCloud.CloudError where e.code == "ran_out_over" {
            guard gen == accountGeneration else { return }
            ranOutOver(r, words: e.words)
        } catch {
            guard gen == accountGeneration else { return }
            ranOutErrors[r.id] = Words.Common.didntGoThrough(what: r.title, why: error.localizedDescription)
        }
    }

    /// A question that ran out and is over already (another device answered it, or it's a week old): tafs cloud says so by its
    /// code, `ran_out_over`, and nothing else ends the row; any other refusal, a 409 for a taf that waits for its Start among
    /// them, is said on the row and leaves it. It goes, and what tafs cloud said of it stands above the rest till the next press.
    private func ranOutOver(_ r: RanOut, words: String?) {
        ranOut.removeAll { $0.id == r.id }
        ranOutNote = words.flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 }
    }

    /// Opens where a tapped alert points.
    func open(_ destination: String) {
        switch destination {
        case "needs-you": requestedTab = .needsYou
        // Account › Connect apps, where an app's sign-in is made again (the brief's `connection` decision).
        case "connect-apps": requestedTab = .account; requestedAccountPage = .apps
        case "usage": usageRequested = true
        case "halt": haltRequestedTaf = nil; haltRequested = true
        case let d where d.hasPrefix("halt:"):
            let cloudID = String(d.dropFirst("halt:".count))
            haltRequestedTaf = cloudTafs.first { $0.value.id == cloudID }.flatMap { holderIDs[$0.key] }
            haltRequested = true
        // A Coach task's run ended (kiff/tafs#210): its line is in Coach's chat.
        case "coach": if mode == .kiff { coachOpen = true }
        // A step a taf handed its owner: Needs you, where "Done" and "Skip it" are, brings it into view.
        case let d where d.hasPrefix("step:"):
            requestedTab = .needsYou
            requestedStep = String(d.dropFirst("step:".count))
        // A taf's own page, by tafs cloud's id (the brief's `check` decision). A taf the app doesn't
        // list opens Needs you instead.
        case let d where d.hasPrefix("taf:"):
            let cloudID = String(d.dropFirst("taf:".count))
            guard let id = cloudTafs.first(where: { $0.value.id == cloudID }).flatMap({ holderIDs[$0.key] }) else {
                requestedTab = .needsYou
                return
            }
            requestedTab = .tafs
            requestedTaf = id
            requestedTafPush = id
        default:
            if let hold = AlertAnswers.request(from: destination) {
                requestedTab = .needsYou
                requestedHold = hold
            }
        }
    }

    // MARK: Opening a screen by name (app/routes.json)

    /// A part of a taf's page, as the app map names it.
    enum TafPage: Equatable, Sendable { case chat, activity, card, setup, startsWhen, resultsGoTo, versions, workflow, memory, share }
    struct TafPageRequest: Equatable, Sendable {
        let taf: UUID
        let page: TafPage
    }
    /// A taf's page, asked for by name: Home pushes it, or the sidebar selects it, and the taf's
    /// page opens on the part asked for and clears this (its Share line and its workflow take
    /// theirs themselves).
    @Published var requestedTafPage: TafPageRequest?

    /// A screen of Settings, asked for by name: Settings opens it and clears this.
    enum AccountPage: Equatable, Sendable { case people, devices, apps, alerts, timeZone, deleteAccount }
    @Published var requestedAccountPage: AccountPage?

    /// The calendar, asked for by name: Home opens it, or the sidebar selects it, and clears this.
    @Published var calendarRequested = false

    /// Opens a screen by its path in the app map (`taf/3f2a/setup/versions`). False, with nothing
    /// changed, when no route matches, the taf it names isn't one the app holds, or the person
    /// may not use that screen.
    @discardableResult
    func open(route path: String) -> Bool {
        guard let match = AppRoute.match(path) else { return false }
        return open(match.route, values: match.values)
    }

    /// Opens a route of the app map with its values. Each route has its case here: a new route
    /// doesn't build until it opens something. Only a screen the person can use opens.
    @discardableResult
    func open(_ route: AppRoute, values: [String: String] = [:]) -> Bool {
        guard signedIn else { return false }
        var id: UUID?
        if route.parameters.contains("taf") {
            guard let named = values["taf"].flatMap({ tafNamed($0) }) else { return false }
            id = named
        }
        guard hasNeeds(of: route, taf: id) else { return false }
        let kiff = mode == .kiff
        let cloud = id.flatMap { cloudTaf(for: $0) } != nil
        switch route {
        case .tafs: requestedTab = .tafs
        case .needsYou: requestedTab = .needsYou
        case .record: requestedTab = .record
        case .calendar:
            guard kiff else { return false }
            requestedTab = .tafs
            calendarRequested = true
        case .coach:
            guard kiff, mayUseCoach else { return false }
            coachOpen = true
        case .haltAll:
            guard showsAccountHalt else { return false }
            haltRequestedTaf = nil
            haltRequested = true
        // The theme and the language are on Settings itself.
        case .account, .accountTheme, .accountLanguage: requestedTab = .account
        // Voice is a section of Settings: Account opens, and consent A's sheet with it while consent isn't given (the
        // watch's "Open on phone" after tafs cloud's `consent_a`). Given already, Settings shows its switch on.
        case .accountVoice:
            // Voice is a KIFF account's: elsewhere (the sample, a device with no account) it opens nothing, as People does.
            guard kiff else { return false }
            requestedTab = .account
            voice.askFromAccount()
        case .accountPeople: return openAccount(.people, when: kiff)
        case .accountDevices: return openAccount(.devices, when: kiff)
        case .accountApps: return openAccount(.apps, when: kiff)
        // Members' requests are on Plan & usage.
        case .accountUsage, .accountUsageRequests:
            guard kiff else { return false }
            usageRequested = true
        case .accountAlerts: return openAccount(.alerts, when: true)
        case .accountTimeZone: return openAccount(.timeZone, when: kiff)
        case .accountDelete: return openAccount(.deleteAccount, when: kiff && kiffAccount != nil)
        case .taf: return openTaf(id, .chat, when: true)
        case .tafActivity: return openTaf(id, .activity, when: true)
        case .tafCard: return openTaf(id, .card, when: true)
        case .tafSetup: return openTaf(id, .setup, when: true)
        case .tafSetupStartsWhen: return openTaf(id, .startsWhen, when: kiff && cloud)
        case .tafSetupResultsGoTo: return openTaf(id, .resultsGoTo, when: kiff && cloud)
        case .tafSetupVersions: return openTaf(id, .versions, when: kiff && cloud)
        case .tafWorkflow: return openTaf(id, .workflow, when: kiff && cloud)
        // The sample's memory is on Setup; a taf on tafs cloud has its own page of it.
        case .tafMemory: return openTaf(id, .memory, when: mode == .sample || (kiff && cloud))
        case .tafHalt:
            guard let id, kiff, cloud, taf(id)?.state != .revoked else { return false }
            haltRequestedTaf = id
            haltRequested = true
        case .tafShare: return openTaf(id, .share, when: kiff)
        }
        return true
    }

    private func openTaf(_ id: UUID?, _ page: TafPage, when allowed: Bool) -> Bool {
        guard let id, allowed else { return false }
        requestedTab = .tafs
        requestedTafPage = TafPageRequest(taf: id, page: page)
        return true
    }

    private func openAccount(_ page: AccountPage, when allowed: Bool) -> Bool {
        guard allowed else { return false }
        requestedTab = .account
        requestedAccountPage = page
        return true
    }

    /// Whether the person has what a route needs (app/routes.json): to manage the taf it names,
    /// or an account capability, as the app already reads them. A need it doesn't know opens nothing.
    func hasNeeds(of route: AppRoute, taf id: UUID?) -> Bool {
        switch route.needs {
        case nil: return true
        case "manages"?: return id.map { manages($0) } ?? false
        case "cards.manage"?: return canManageCards
        case "members.manage"?: return canManagePeople
        case "billing.manage"?: return managesBilling
        case "account.delete"?: return mayDeleteAccount
        default: return false
        }
    }

    /// The taf a route's `{taf}` names: tafs cloud's id for it (app/routes.py), or the app's own
    /// id, or its KIFF agent. Nil for a taf the app doesn't list, and never a trial's chat.
    func tafNamed(_ value: String) -> UUID? {
        let listed = tafs + otherAgents
        if let id = UUID(uuidString: value), listed.contains(where: { $0.id == id }) { return id }
        let agent = cloudTafs.first { $0.value.id == value }?.key ?? value
        return holderIDs[agent].flatMap { id in listed.contains { $0.id == id } ? id : nil }
    }

    static let alertHandoffAccount = "kiff.alert-handoff"

    /// A KIFF alert target whose secret tafs cloud hasn't confirmed yet. Registering a target
    /// replaces the account's one before, and KIFF shows the new secret only once: until tafs
    /// cloud has it, KIFF's alerts fail its check. So the secret is kept here, in the
    /// Keychain, and handed over again until tafs cloud takes it.
    private struct AlertHandoff: Codable {
        let tenant: String
        let target: KIFFClient.AlertTarget
    }

    /// Held in memory as well: the Keychain keeps it across a relaunch, but may refuse a
    /// write (an unsigned build), and the hand-over must still be retried while the app runs.
    private var handoffInMemory: AlertHandoff?

    private var pendingHandoff: AlertHandoff? {
        get {
            if let h = handoffInMemory { return h.tenant == kiffTenant ? h : nil }
            guard let json = Keychain.load(Self.alertHandoffAccount),
                  let h = try? JSONDecoder().decode(AlertHandoff.self, from: Data(json.utf8)), h.tenant == kiffTenant else { return nil }
            return h
        }
        set {
            handoffInMemory = newValue
            if let newValue, let data = try? JSONEncoder().encode(newValue) {
                Keychain.save(String(decoding: data, as: UTF8.self), for: Self.alertHandoffAccount)
            } else {
                Keychain.delete(Self.alertHandoffAccount)
            }
        }
    }

    /// KIFF's alert target for the account (kiff/tafs#206), set up on a step the owner has
    /// just confirmed with Face ID, with no prompt of its own: a paused run then hears the
    /// owner's answer whether or not a phone turned alerts on. Called with `kiff.setupSigner`
    /// set. Best effort: what doesn't finish is done at the next signed step, and the app asks
    /// a run to go on after each answer anyway.
    private func keepKIFFAlerts(tenant: String, gen: Int) async {
        guard canAnswerHolds != false else { return }
        if pendingHandoff == nil {
            if (try? await cloud.alertsKept()) != false { return } // kept already, or unknown: not now
            guard gen == accountGeneration,
                  let target = try? await kiff.registerAlertTarget(url: cloud.alertsURL),
                  gen == accountGeneration else { return }
            // Kept before anything else can fail: KIFF already signs with this secret.
            pendingHandoff = AlertHandoff(tenant: tenant, target: target)
        }
        guard let handoff = pendingHandoff, (try? await cloud.keepAlerts(handoff.target)) != nil,
              gen == accountGeneration else { return }
        pendingHandoff = nil
    }

    // MARK: Coach's tools (docs/coach.md › Coach's tools step)

    /// Reads Coach's tools as KIFF has them, from tafs cloud: what's still to give, if anything.
    /// A read that fails leaves what was read.
    func loadCoachTools() async {
        guard mode == .kiff, setupTaf != nil else { return }
        let gen = accountGeneration
        guard let read = try? await cloud.setupRead(), gen == accountGeneration else { return }
        showCoachTools(read.tools)
    }

    /// What tafs cloud said of Coach's tools. Once they're given, a held `version_install` of
    /// Coach's is an install: what's held is read again so it shows as one.
    private func showCoachTools(_ tools: TafsCloud.CoachTools?) {
        let wasGiven = coachTools?.given == true
        coachTools = tools
        if tools?.given == true {
            coachToolsAsked = false
            if !wasGiven, !held.isEmpty { Task { await refresh() } }
        }
    }

    /// The tools step put off: the row above the conversation opens it again.
    func notNowCoachTools() { coachToolsAsked = false }

    /// Gives Coach its tools, as tafs cloud says they're still to give (`GET /v1/setup`'s
    /// `tools`): one Face ID, then the batch of connections, sent as it came and signed, then
    /// Coach's Cards' draft, sent as it came. The phone builds neither: tafs cloud reads KIFF
    /// each time, so every phone of the account agrees. A name a vendor's tool holds stops it
    /// before anything is asked or sent, and says which. True once nothing's left to give.
    /// `asked`: a computer's ask for this step once Coach exists, answered only while the step as read now draws the very
    /// frame the person saw; its stored batch goes byte for byte and names the ask (`approveCoachToolsAsk`).
    func giveCoachTools(asked: Ask? = nil, drawn: AskFrame? = nil) async -> Bool {
        // Before Coach exists, its tools are given by starting it: one Face ID for both.
        if setupTaf == nil, coachStart?.startable == true {
            guard !givingCoachTools else { return false }
            // A device that can't approve (no Face ID or Touch ID, or it's off for tafs) signs nothing: the approval key
            // needs one, never the passcode. Its words say what to do, and nothing is asked or sent.
            if approvalBlocked {
                coachToolsError = approvalReadiness.short(kind: Biometry.kind)
                return false
            }
            // The Card step asks for no signature when its plain list isn't exactly what the draft signs (shown = signed).
            if let start = coachStart, start.cardStep(face: Biometry.isFace),
               !start.cardStepSigns || !start.batchSigns(mcp: coachMCP) || coachDraftSigns(start) == nil {
                coachToolsError = Words.Version.outOfDateCard
                return false
            }
            givingCoachTools = true
            defer { givingCoachTools = false }
            coachToolsError = nil
            setupError = nil
            let started = await startSetup()
            // Said on the step the person tapped from, where they're looking.
            if !started { coachToolsError = setupError ?? lastError }
            return started && coachTools?.toGive != true
        }
        guard mode == .kiff, sessionHasKey, let tenant = kiffTenant, setupTaf != nil else { return false }
        guard !givingCoachTools, !approvalBlocked else { return false }
        givingCoachTools = true
        defer { givingCoachTools = false }
        let gen = accountGeneration
        coachToolsError = nil
        // What the step showed the person, before the read below redraws it: only its bytes are signed.
        let shown = coachTools
        let tools: TafsCloud.CoachTools
        do {
            guard let read = try await cloud.setupRead().tools else { return false }
            tools = read
        } catch {
            if gen == accountGeneration { coachToolsError = Words.Coach.toolsNotRead(why: error.localizedDescription) }
            return false
        }
        guard gen == accountGeneration else { return false }
        showCoachTools(tools)
        switch tools.state {
        case "given": return true
        case "taken":
            coachToolsError = tools.taken.map { Words.Coach.Taken.named(name: "\($0)") } ?? Words.Coach.Taken.unnamed
            return false
        case "to_give": break
        default:
            coachToolsError = Words.Coach.toolsUnknown
            return false
        }
        guard tools.connect != nil || tools.card != nil || tools.together != nil else { return false }
        // A computer's ask answers only the step as read now: the very frame the person saw, or nothing is signed.
        if let asked {
            guard let now = coachToolsAskFrameAfter(asked, tools), now == (drawn ?? askFrames[asked.id]) else {
                coachToolsError = Words.Version.outOfDateCard
                return false
            }
        }
        // Only the step that was shown is signed: tafs cloud's read now must be byte for byte the batch, the
        // Cards' draft and the pair the person read. On any difference nothing is signed; the step is drawn
        // again from this read (above), and the person reads it and gives again.
        guard let shown, Self.toolsBodies(shown) == Self.toolsBodies(tools), tools.draftSigns, tools.batchSigns(mcp: coachMCP) else {
            coachToolsError = Words.Version.outOfDateCard
            return false
        }
        // Coach's Cards are signed from the body as their preview draws them: a Card that opens a category or is scoped
        // with none of KIFF's lines drawn for it, or one the preview leaves out, is never signed (`KIFFClient.cardsUnworded`).
        // Refused here, before the Face ID and before the batch goes in, as Android's Give: nothing of the step is sent.
        let drafts = [tools.together?.draft.map { ($0.body, $0.cards.map(\.lines)) }, tools.card.map { ($0.body, $0.cards.map(\.lines)) }]
        if drafts.compactMap({ $0 }).contains(where: { KIFFClient.cardsUnworded(body: $0.0, drawn: $0.1) }) {
            coachToolsError = Words.Approval.cardWordsMissing
            return false
        }
        // The one confirmation: it gives Coach its Cards, and the connections go under it.
        do {
            // The sheet says why it asks: the Card bounds what Coach can do. A Mac's Touch ID continues its own "tafs is trying to".
            _ = try await signer.sign(Data("tafs.coach-tools.v1|\(tenant)".utf8),
                                      reason: PromptReason.pick(Words.Coach.Prompt.giveCardWhy, mac: Words.Coach.Prompt.giveCardWhyMac), grants: true)
        } catch {
            if gen == accountGeneration { coachToolsError = ApprovalReadiness.notApproved(error, kind: Biometry.kind) }
            return false
        }
        guard gen == accountGeneration else { return false }
        let signer = self.signer
        kiff.tenant = tenant
        kiff.setupSigner = { try signer.signConfirmed($0) }
        defer { kiff.setupSigner = nil }
        do {
            // tafs cloud's pair (kiff/tafs#881): the batch and Coach's Cards under this one Face ID,
            // signed once by the approval key. Coach exists, so nothing is claimed after it.
            if let pair = tools.together, let connect = pair.connect, let draft = pair.draft, !approvalKeyUnheld {
                if KIFFClient.cardsUnworded(body: draft.body, drawn: draft.cards.map(\.lines)) { throw KIFFClient.CardWordsMissing() }
                _ = try await sendTogether(connect, draft, batchBody: asked.map { Data($0.body.utf8) }, ask: asked?.id, tenant: tenant, gen: gen)
                guard gen == accountGeneration else { return false }
                await loadCoachTools()
                return coachTools?.given == true
            }
            // A computer's ask: its stored bytes, naming it, so KIFF closes the ask. Otherwise tafs cloud's batch as it comes.
            if let connect = tools.connect { try await kiff.connectBatch(asked.map { Data($0.body.utf8) } ?? connect.body, ask: asked?.id) }
            guard gen == accountGeneration else { return false }
            // tafs cloud drafts the Cards over tools KIFF holds: where it sent none with the
            // batch, they come once the batch is in. The person never read them, so they're never
            // signed here: the step is drawn again with them, and the next Give gives them.
            if tools.card == nil, tools.connect != nil {
                let after = try await cloud.setupRead().tools
                guard gen == accountGeneration else { return false }
                if after?.card != nil {
                    showCoachTools(after)
                    coachToolsError = Words.Version.outOfDateCard
                    return false
                }
            }
            if let card = tools.card {
                if KIFFClient.cardsUnworded(body: card.body, drawn: card.cards.map(\.lines)) { throw KIFFClient.CardWordsMissing() }
                try await kiff.submitDraft(card.body)
            }
        } catch {
            if gen == accountGeneration { coachToolsError = Words.Coach.toolsNotGiven(why: error.localizedDescription) }
            return false
        }
        guard gen == accountGeneration else { return false }
        await loadCoachTools()
        // The batch went and KIFF took it, yet tafs cloud still asks for the very same batch: nothing was connected (KIFF counted
        // every tool as already there). Said, in tafs cloud's words when it sends them, never a silent redraw (as Android).
        if let sent = tools.connect, let after = coachTools, after.toGive, after.connect?.body == sent.body {
            let said = after.step?.notConnected.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            coachToolsError = said.isEmpty ? Words.Coach.toolsNotGiven(why: "").trimmingCharacters(in: .whitespaces) : said
            return false
        }
        return coachTools?.given == true
    }

    /// The bytes Coach's tools step signs, as tafs cloud wrote them: the batch, the Cards' draft,
    /// and the pair's two. What was shown and what's signed are compared by these alone.
    nonisolated static func toolsBodies(_ tools: TafsCloud.CoachTools) -> [Data?] {
        [tools.connect?.body, tools.card?.body, tools.together?.connect?.body, tools.together?.draft?.body]
    }

    /// The account's Coach: the Setup taf's KIFF agent. A held version_install is Coach's only when KIFF's own record
    /// says Coach made it (its `subject` is this agent, `KIFFMapping.install`), whatever the state of Coach's tools: that
    /// state says nothing about whose call it is, and reading it here left a card's install unable to settle Coach's
    /// hold, which then lapsed (kiff/tafs#206).
    private var coachAgent: String? {
        guard let agent = setupTaf?.kiffAgent, !agent.isEmpty else { return nil }
        return agent
    }

    /// iOS gave this phone a push token (at launch, and whenever it changes).
    func pushTokenArrived(_ token: Data) async {
        pushToken = token.map { String(format: "%02x", $0) }.joined()
        await syncPush()
    }

    /// Tells tafs cloud this phone's token again (tokens change), with a secret it hasn't
    /// confirmed yet if there is one, and learns whether the account's alerts are set up.
    func syncPush() async {
        guard mode == .kiff else { return }
        guard let token = pushToken else {
            // No token yet, and alerts not on: a phone that serves a watch asks iOS for one anyway, for the silent pushes its
            // watch's threads move with (iOS gives it with no permission). It arrives at `pushTokenArrived`, which comes back here.
            if UserDefaults.standard.object(forKey: alertsEnabledKey) as? Bool != true, servesWatch() { requestPushToken?() }
            return
        }
        let gen = accountGeneration
        let handoff = pendingHandoff
        if UserDefaults.standard.object(forKey: alertsEnabledKey) as? Bool == false {
            alertsReady = false
            if let handoff, (try? await cloud.keepAlerts(handoff.target)) != nil, gen == accountGeneration { pendingHandoff = nil }
            await registerBackgroundOnly(token, gen: gen)
            return
        }
        if UserDefaults.standard.object(forKey: alertsEnabledKey) as? Bool != true && handoff == nil {
            // A different account must not inherit this phone's earlier alert consent.
            let previous = try? await cloud.phoneAlerts(token)
            guard gen == accountGeneration else { return }
            guard previous?.enabled == true else {
                alertsReady = false
                await registerBackgroundOnly(token, gen: gen)
                return
            }
            UserDefaults.standard.set(true, forKey: alertsEnabledKey)
        }
        guard let status = try? await cloud.registerPush(deviceToken: token, environment: Self.pushEnvironment, sound: alertSound, target: handoff?.target, kinds: savedAlertKinds) else {
            if gen == accountGeneration { alertsReady = false }
            return
        }
        guard gen == accountGeneration else { return }
        if handoff != nil { pendingHandoff = nil }
        applyPush(status)
    }

    /// Whether this phone serves an Apple Watch that has tafs: then, with alerts off, it still takes its watch's silent pushes.
    /// False on a Mac and on an iPad. A test's own.
    var servesWatch: @MainActor () -> Bool = { WatchPushRelay.watchListening }

    /// Alerts off on a phone that serves a watch (row 13, as Android's): tafs cloud keeps its token for background pushes only
    /// (`alerts: false`): every silent change its watch's threads move with, and never a visible alert, nor an alert target.
    /// Nothing with no watch. A failure leaves it for the next sync.
    private func registerBackgroundOnly(_ token: String, gen: Int) async {
        guard servesWatch(), gen == accountGeneration else { return }
        _ = try? await cloud.registerPush(deviceToken: token, environment: Self.pushEnvironment, sound: alertSound, alerts: false)
    }

    // MARK: Guidance on alerts (the owner's call, row 13; as Android's)

    /// What tafs says about alerts: notifications blocked in Settings, with the way there and a check on return; and, once per
    /// phone, that its watch is using tafs.
    enum AlertsPrompt: Equatable { case blocked, watchFirst }
    @Published var alertsPrompt: AlertsPrompt?
    /// After Open Settings: whether alerts are on now, said once on return.
    @Published var alertsRecheck: String?
    /// Opened Settings from the blocked prompt: checked again when tafs is back.
    private var awaitingNotificationSettings = false
    /// iOS's notification permission for tafs now; nil where there's none to read (the app's own).
    var notificationAuthorization: (@MainActor () async -> UNAuthorizationStatus)?
    /// Opens tafs's own notification settings (the app's own).
    var openNotificationSettings: (@MainActor () -> Void)?
    /// The watch has asked this phone something: set by the relay, read here.
    nonisolated static let watchUsedKey = "watch.used"
    /// The watch prompt was shown on this phone: never again.
    nonisolated static let watchPromptShownKey = "alerts.watch_prompt_shown"

    /// The blocked prompt's words: with the watch's line only on a phone that serves one.
    var alertsBlockedBody: String {
        servesWatch() ? Words.Alert.Blocked.bodyWatch : Words.Alert.Blocked.body(device: "\(ThisDevice.kind)")
    }

    /// Open Settings: to tafs's own switch, and the permission is read again on return.
    func goToNotificationSettings() {
        alertsPrompt = nil
        awaitingNotificationSettings = true
        openNotificationSettings?()
    }

    /// Back in tafs: after Open Settings, whether alerts are on now, said once, and turned on when they may be. And the watch
    /// prompt, once per phone, when its watch has used tafs and alerts aren't on.
    func checkAlertsOnReturn() async {
        guard mode == .kiff, !Screenshots.enabled else { return }
        if awaitingNotificationSettings {
            awaitingNotificationSettings = false
            let status = await notificationAuthorization?()
            if status == .authorized || status == .provisional {
                alertsRecheck = Words.Alert.nowOn
                await turnOnAlerts()
            } else {
                alertsRecheck = Words.Alert.stillOff
            }
            return
        }
        let defaults = UserDefaults.standard
        guard alertsPrompt == nil, alertsReady != true, defaults.bool(forKey: Self.watchUsedKey),
              !defaults.bool(forKey: Self.watchPromptShownKey) else { return }
        defaults.set(true, forKey: Self.watchPromptShownKey)
        alertsPrompt = .watchFirst
    }

    /// Sound for alerts on this device (Settings, Notifications & haptics; the 901 test). Off,
    /// tafs cloud sends this device's alerts quietly: they still arrive, with no sound or banner.
    var alertSound: Bool {
        get { UserDefaults.standard.object(forKey: Self.alertSoundKey) as? Bool ?? true }
        set {
            objectWillChange.send()
            UserDefaults.standard.set(newValue, forKey: Self.alertSoundKey)
            Task { await syncPush() }
        }
    }
    static let alertSoundKey = "alertSound"

    private func applyPush(_ status: TafsCloud.PushStatus) {
        canAnswerHolds = status.answers
        alertsReady = status.alerts && pendingHandoff == nil
    }

    /// Whether this person may answer held calls, as tafs cloud last said; only their phones
    /// are alerted. nil until known.
    @Published private(set) var canAnswerHolds: Bool?

    /// Turns on alerts for the account's held calls, so they reach this phone with tafs closed:
    /// the owner allows notifications, with no Face ID; the phone points the
    /// account's KIFF alert target at tafs cloud (a signed setup call) and hands tafs cloud
    /// the target's signing secret with its push token. A secret tafs cloud didn't take last
    /// time is handed over again first, without registering a new one. True once done.
    @discardableResult
    func turnOnAlerts() async -> Bool {
        guard mode == .kiff, sessionHasKey, let tenant = kiffTenant else {
            lastError = Words.Alert.signInAgain
            return false
        }
        guard !turningOnAlerts else { return false }
        turningOnAlerts = true
        defer { turningOnAlerts = false }
        let gen = accountGeneration

        // iOS no longer asks once it was refused: say so, with the way to tafs's own switch, rather than a line to act on alone.
        if await notificationAuthorization?() == .denied {
            alertsPrompt = .blocked
            return false
        }
        guard await askNotificationPermission?() ?? false else {
            lastError = Words.Alert.allowNotifications
            return false
        }
        if pushToken == nil { requestPushToken?() }
        for _ in 0..<40 where pushToken == nil { try? await Task.sleep(nanoseconds: 250_000_000) }
        guard let token = pushToken else {
            lastError = Words.Alert.noPushTokenDevice(device: "\(ThisDevice.kind)")
            return false
        }

        var handoff = pendingHandoff
        if handoff == nil {
            // No Face ID here (`AlertsTests`): the alert target is a signed setup call KIFF takes
            // with the device key, which signs with no prompt, as Refuse and Halt all do. It grants
            // no authority (`KIFFClient.grantsAuthority`), so the approval key never signs it; a
            // prompt here only confirmed a signature nothing checks, before any job had started.
            guard gen == accountGeneration else { return false }
            let signer = self.signer
            kiff.tenant = tenant
            kiff.setupSigner = { try signer.signConfirmed($0) }
            defer { kiff.setupSigner = nil }
            do {
                let target = try await kiff.registerAlertTarget(url: cloud.alertsURL)
                guard gen == accountGeneration else { return false }
                // Kept before anything else can fail: KIFF already signs with this secret.
                handoff = AlertHandoff(tenant: tenant, target: target)
                pendingHandoff = handoff
            } catch KIFFClient.KIFFError.server(403, let message, _) {
                lastError = message.contains("phone_alert_url_forbidden") || message.contains("app backend")
                    ? Words.Alert.kiffDoesntSend
                    : Words.Alert.roleCant
                return false
            } catch {
                lastError = Words.Alert.notOn(why: "\(error.localizedDescription)")
                return false
            }
        }
        do {
            let status = try await cloud.registerPush(deviceToken: token, environment: Self.pushEnvironment, sound: alertSound, target: handoff?.target, kinds: savedAlertKinds)
            guard gen == accountGeneration else { return false }
            pendingHandoff = nil
            UserDefaults.standard.set(true, forKey: alertsEnabledKey)
            applyPush(status)
            await loadPhoneAlerts()
            return status.alerts
        } catch {
            lastError = Words.Alert.alertsAlmostTafsCloudDid(why: "\(error.localizedDescription)")
            alertsReady = false
            return false
        }
    }

    /// Reloads Cards and held calls from KIFF; in sample mode, plays the next sample actions.
    /// KIFF's account, read only while it isn't known yet; nil when it can't be read.
    private func accountIfUnknown() async -> KIFFClient.Account? {
        guard kiffAccount == nil else { return nil }
        return try? await kiff.me()
    }

    /// How long to wait between reads for a hold an alert announced. Tests shorten it.
    var holdAlertRetry: [UInt64] = [1_500_000_000, 4_000_000_000]

    /// A hold's alert showed with tafs open: KIFF is read, and read again a little later while
    /// its list of held calls doesn't have the hold yet, so Needs you never says nothing waits
    /// under an alert that says something does (the 755 retest).
    func refreshUntilHeld(_ hold: String) async {
        await refresh()
        for wait in holdAlertRetry {
            guard mode == .kiff, !held.contains(where: { $0.kiffID == hold }) else { return }
            try? await Task.sleep(nanoseconds: wait)
            await refresh()
        }
    }

    /// Reads KIFF again a moment after the next hold expires, so an expired hold leaves Needs
    /// you, the chat and the lock screen then, not at the next refresh (the 789 retest).
    private var expiryRead: Task<Void, Never>?
    private func readAgainAtExpiry() {
        expiryRead?.cancel()
        guard mode == .kiff, let next = held.map(\.expiresAt).filter({ $0 > clock() }).min() else { return }
        let wait = max(1, next.timeIntervalSince(clock()) + 2)
        expiryRead = Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(wait * 1_000_000_000))
            guard !Task.isCancelled else { return }
            await self?.refresh()
        }
    }

    /// Draws the chat again once a held card's wait for the taf's words is over
    /// (`heldWaitsForWords`), so it shows then even if no words came.
    private var heldShowing: Task<Void, Never>?
    private func showHeldAfterWaiting() {
        heldShowing?.cancel()
        let now = clock()
        guard let next = held.map({ $0.heldAt.addingTimeInterval(Self.heldWaitsForWords) }).filter({ $0 > now }).min() else { return }
        let wait = next.timeIntervalSince(now) + 0.5
        heldShowing = Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(wait * 1_000_000_000))
            guard !Task.isCancelled else { return }
            self?.objectWillChange.send()
        }
    }

    /// What a refresh the app made by itself couldn't do (the 930 test), said quietly where
    /// the account's name is, never as an alert: "Can't reach KIFF". The app tries again by
    /// itself; nil once a refresh goes through.
    @Published private(set) var unreachable: String?
    /// Whether the app is still trying again by itself; after a few tries it waits for the
    /// next return to the app or a pull to refresh.
    @Published private(set) var retryingRefresh = false
    private var retrying: Task<Void, Never>?
    private var retries = 0
    /// The waits between tries, then no more until the person comes back or pulls.
    static let retryWaits: [UInt64] = [2, 10, 30, 60, 120]

    /// Words true to what failed: the network, or KIFF answering with an error.
    nonisolated static func refreshWords(_ error: Error) -> String {
        let network: Set<URLError.Code> = [.networkConnectionLost, .notConnectedToInternet, .timedOut, .cannotConnectToHost,
                                           .cannotFindHost, .dnsLookupFailed, .dataNotAllowed, .internationalRoamingOff,
                                           .secureConnectionFailed]
        if let e = error as? URLError, network.contains(e.code) { return Words.Home.cantReachKiff }
        return Words.Home.couldntLoadFromKiff
    }

    /// A refresh failed: say so quietly, and refresh again a moment later, then less often,
    /// and stop after a few tries.
    private func refreshFailed(_ words: String, gen: Int) {
        guard gen == accountGeneration else { return }
        unreachable = words
        // What was read before stands; what never was says so.
        if heldReadState == .reading { heldReadState = .unread }
        if recordReadState == .reading { recordReadState = .unread }
        retrying?.cancel()
        guard retries < Self.retryWaits.count else { retryingRefresh = false; return }
        let seconds = Self.retryWaits[retries]
        retries += 1
        retryingRefresh = true
        retrying = Task { [weak self] in
            try? await Task.sleep(nanoseconds: seconds * 1_000_000_000)
            guard let self, !Task.isCancelled, self.accountGeneration == gen, self.unreachable != nil else { return }
            await self.refresh(retry: true)
        }
    }

    /// `retry`: the app's own try again. Any other refresh (back in the app, a pull) starts
    /// the tries over.
    func refresh(retry: Bool = false) async {
        guard mode == .kiff else { playNextDemoActions(); return }
        if !retry { retries = 0 }
        // Faces or fingerprints changed since the approval key was made: it can't sign again,
        // so the phone says so now, not after a tap. Its new key counts after a new sign-in.
        if signer.renewApprovalKeyIfBiometricsChanged() { lostApprovalKey() }
        refreshing = true
        let gen = accountGeneration
        let presentation = presentationGeneration
        // Dropped before its answer: the list wasn't read, so it isn't shown as loaded (and
        // empty). The next refresh reads it.
        var cancelled = false
        defer {
            refreshing = false
            DriveWaits.emit("refreshed")
            // Read or not, this account's list is no longer loading (KIFF's error shows).
            if mode == .kiff, gen == accountGeneration, !cancelled { listLoaded = true }
        }
        do {
            // One list per refresh (#91), made by tafs cloud from its tafs and KIFF's Cards
            // and held calls. The held calls themselves are read from KIFF here: the owner
            // answers what KIFF holds, as KIFF sent it.
            async let home = cloud.home()
            async let calls = kiff.heldCallsRead()
            async let activity = activityCalls()
            async let events = try? cloud.events()
            // Which account this is, once a sign-in: it doesn't change under it. Read beside
            // the list and set before it's shown: its time zone is the one the list's times
            // are drawn in (kiff/tafs#211, 6.11).
            async let me = accountIfUnknown()
            let read = try await calls
            let list = try await home
            let done = await activity
            let happened = await events
            let account = await me
            guard gen == accountGeneration, presentation == presentationGeneration else { return }
            // KIFF and tafs cloud answered: nothing to say, and no retry waiting.
            if gen == accountGeneration {
                unreachable = nil
                retries = 0
                retryingRefresh = false
                retrying?.cancel()
                retrying = nil
            }
            // The account read began under this generation: a sign-out or another sign-in
            // meanwhile moves it on, and the old account (and its zone) is dropped here.
            guard gen == accountGeneration else { return }
            if kiffAccount == nil, var account {
                // A new account still on UTC: tafs cloud takes this phone's zone, with no question,
                // when it can (docs/api.md). Asked only then, so it costs nothing afterwards.
                if (account.timeZone ?? "UTC") == "UTC", TimeZone.current.identifier != "UTC",
                   let zone = try? await cloud.setupRead().timeZone, gen == accountGeneration {
                    account.timeZone = zone
                }
                guard gen == accountGeneration else { return }
                kiffAccount = account
                offerTimeZone(account)
            }
            // KIFF says how this session approves (`approval_mode` in `GET /v1/me`): a view-only one is shown as such as
            // soon as the account loads, not only once registering the approval key is refused. Only KIFF's word sets
            // it; a new sign-in that approves clears it (`useSession`). As Android's `showAccount`.
            if account?.viewOnly == true {
                approvalKeyLost = true
                approvalViewOnly = true
            }
            show(list, read.calls, unread: read.unread)
            // Your brief, read with the list: tafs cloud answering `/v1/brief` is what turns it on
            // (a 404, an error or a brief with nothing in it keeps Needs you as today).
            await loadBrief()
            guard gen == accountGeneration else { return }
            // An account with no taf: Home lists the recipes, where tafs cloud says so, so they're
            // read with each refresh that finds none, not only when Coach opens (docs/ios-app.md).
            if tafs.isEmpty {
                await loadRecipes()
                guard gen == accountGeneration else { return }
            }
            // The account's halt, read here when no taf runs: its row reads it for itself, and
            // without a taf there was no row. A halt outlives the tafs it was made over, and its
            // row is the only place to resume from (docs/approvals.md, Halting).
            if cloudTafs.isEmpty, canManageCards {
                await refreshHalt(nil)
                guard gen == accountGeneration else { return }
            }
            // The gallery, with each refresh: + New opens it, and the strip under the list
            // leaves out what the account runs now.
            await loadGallery()
            guard gen == accountGeneration else { return }
            // The AI-data consent: its screen comes up after sign-in while it isn't given.
            await loadAIConsent()
            guard gen == accountGeneration else { return }
            // What the tafs did, as KIFF records it (kiff/tafs#102), not only the answers given
            // on this device. A KIFF that doesn't let the phone read it leaves the record as it is.
            if let done {
                record = withDecisions(KIFFMapping.record(done, ids: holderIDs, vendors: toolVendors))
                await nameRecordLines(gen: gen)
                // The first record of the session settles the order again: the taf used last
                // comes first from the start, not only after the app comes back.
                if gen == accountGeneration, !orderHasRecord {
                    orderHasRecord = true
                    settleListOrder()
                    rememberList()
                }
            }
            // What happened in tafs itself sits beside KIFF's calls (kiff/tafs#236, items 15 and 19).
            if let happened {
                record = (record.filter { $0.kind != .inTafs } + inTafs(happened)).sorted { $0.at > $1.at }
            }
            if done != nil, happened != nil { recordReadState = .read } else if recordReadState == .reading { recordReadState = .unread }
            if !list.removing.isEmpty {
                await finishRemovals(list.removing, gen: gen)
                // Finishing waited: another account may be signed in now, with its own tafs.
                guard gen == accountGeneration else { return }
            }
            // What this person may do with each taf: whether they manage it decides its Doors,
            // dial, Versions and Halt, so it's read with the list, not only from People.
            await refreshAccess(gen: gen)
            await refreshConnections()
            // The balance, for Settings' Plan card and Home's line: tafs cloud's read alone, quietly.
            await refreshPlan(gen: gen)
        } catch KIFFClient.KIFFError.unauthorized {
            forgetSession()
            lastError = KIFFClient.KIFFError.unauthorized.localizedDescription
        } catch let error as TafsCloud.CloudError where error.status == 401 {
            // tafs cloud passes on KIFF's refusal of this sign-in as a 401 ("KIFF did not accept this sign-in"):
            // the session has ended, whichever read said so first. It's forgotten and sign-in shows, never
            // "Couldn't load your tafs" with a Try again that can't help (a session left by an older build).
            // Only a 401: an outage or any other refusal keeps the session, as before.
            forgetSession()
            lastError = KIFFClient.KIFFError.unauthorized.localizedDescription
        } catch is CancellationError {
            // A refresh the app itself dropped (a newer one, a view that went away): not an
            // error to show ("Couldn't reach KIFF: cancelled").
            cancelled = true
        } catch let error as URLError where error.code == .cancelled {
            cancelled = true
        } catch is TafsCloud.CloudError {
            // A refresh is the app's own doing, so it never shows as "Not done" (the 930 test).
            refreshFailed(Words.Home.couldntLoadTafs, gen: gen)
            if !listLoaded { listUnread = true }
        } catch {
            refreshFailed(Self.refreshWords(error), gen: gen)
            if !listLoaded { listUnread = true }
        }
    }

    /// Shows tafs cloud's list as it is, and KIFF's held calls. A taf keeps its id for its
    /// agent and a held call its id from KIFF's, so the lock screen notifies once and rows
    /// are not recreated.
    func show(_ home: TafsCloud.Home, _ exceptions: [KIFFClient.CardException], unread: Int = 0) {
        cardUnitExceptions = home.cardUnitExceptions ?? []
        showSteps(home.yourSteps ?? [])
        // A chat being set aside isn't drawn again by a read meanwhile, as on Android: `coachWaiting`
        // leaves it out until tafs cloud answers, and a refusal brings it back.
        coachWaitingListed = (home.coachWaiting ?? []).filter { $0.usable }
        coachWaitingClear = home.coachWaitingClear.flatMap { $0.usable ? $0 : nil }
        repliesWaiting = home.repliesWaiting?.items ?? []
        homeNeedsYou = home.needsYou
        signInNeeds = home.signIns?.items ?? []
        needsYouOrder = home.needsYouOrder?.refs
        reconnects = home.reconnects?.items ?? []
        ranOut = home.ranOut?.items ?? []
        ranOutUnread = home.ranOutUnread?.value ?? false
        homeHeadline = home.headlineWords
        homeLabels = home.labels?.items ?? []
        homeLabelsAll = home.labelsWords?.all
        var running: [String: TafsCloud.CloudTaf] = [:]
        for t in home.tafs { if let c = t.cloudTaf { running[t.kiffAgent] = c } }
        cloudTafs = running
        unfinishedRemovals = home.removing
        doorsOffered = home.doorsOffered ?? []
        let before = Set(tafs.map(\.id))
        tafs = home.tafs.map { KIFFMapping.taf($0, id: holderID($0.kiffAgent), owner: ownerName) }
        if Set(tafs.map(\.id)) != before || listOrder.isEmpty { settleListOrder() }
        if let half = home.settingUp {
            // Home lists tafs only: a half-made taf among them, and `others`, which only repeats
            // these for older apps, isn't drawn. KIFF's own agents never show here.
            settingUp = half.filter { !$0.name.isEmpty }.map { s in
                var t = Taf(id: holderID(s.kiffAgent.isEmpty ? "setting-up:" + s.name : s.kiffAgent), name: s.name, job: "", tools: [],
                            colorIndex: s.color, card: Card(rules: [], issuedBy: ownerName))
                t.settingUp = true
                t.finish = s.finish
                t.discard = s.discard
                // Its Cards, to revoke on Discard: as `discard` names them, else from `others`' repeat of it.
                t.kiffCardIDs = s.discardCards ?? home.others.first { $0.kiffAgent == s.kiffAgent && !s.kiffAgent.isEmpty }?.card.ids ?? []
                t.now = s.finish?.words ?? ""
                return t
            }
            otherAgents = []
        } else {
            settingUp = []
            otherAgents = home.others.map { KIFFMapping.taf($0, id: holderID($0.kiffAgent), owner: ownerName) }
        }
        // Each open trial is its own entry in the menu, under its taf (kiff/tafs#173).
        for t in home.tafs where t.id != nil { setTrial(t.trial, of: holderID(t.kiffAgent)) }
        let coach = coachAgent
        held = exceptions.filter { $0.kind != "card_unit" }.map { KIFFMapping.held($0, tafID: holderID($0.subject), coach: coach) }
        heldUnread = unread
        heldReadState = .read
        unanswerable = unanswerable.filter { id, _ in held.contains { $0.id == id } }
        readAgainAtExpiry()
        showHeldAfterWaiting()
        listLoaded = true
        listUnread = false
        rememberList()
        notifyHeld()
    }

    /// The app's id for a KIFF agent's taf, the same for the whole session.
    /// Who holds a call, as the owner reads it: its taf's name, or **Coach** for a call from
    /// Coach's own agent, which no taf in the list is; nil when neither.
    func holderName(_ tafID: UUID) -> String? {
        if let name = taf(tafID)?.name { return name }
        return isCoach(tafID) ? Words.Coach.title : nil
    }

    /// Whether `tafID` is Coach's own agent: the one named `setup`, or this account's Setup agent (`coachAgent`), whose holds
    /// were headed "A taf" before.
    func isCoach(_ tafID: UUID) -> Bool {
        holderIDs[Self.setupAgent] == tafID || coachAgent.map { holderIDs[$0] == tafID } == true
    }

    private func holderID(_ agent: String) -> UUID {
        if let id = holderIDs[agent] { return id }
        let id = UUID()
        holderIDs[agent] = id
        return id
    }

    /// tafs cloud's events as Activity entries, in the owner's words: one a taf, and one for
    /// each taf when it was all of them.
    func inTafs(_ events: [TafsCloud.AccountEvent]) -> [RecordEntry] {
        events.flatMap { e -> [RecordEntry] in
            let ids: [UUID] = e.taf.map { id in cloudTafs.first { $0.value.id == id }.flatMap { holderIDs[$0.key] }.map { [$0] } ?? [] }
                ?? tafs.map(\.id)
            guard let (title, detail) = Self.eventWords(e) else { return [] }
            return ids.map { taf in
                RecordEntry(id: KIFFMapping.recordID("event|\(e.kind)|\(e.at.timeIntervalSince1970)|\(taf)"), tafID: taf,
                            kind: .inTafs, title: title, detail: detail, at: e.at)
            }
        }
    }

    static func eventWords(_ e: TafsCloud.AccountEvent) -> (String, String)? {
        let door = e.app.map(DoorNames.label) ?? Words.Record.Event.aDoor
        let who = e.from ?? Words.Record.Event.someone
        switch e.kind {
        case "halted": return (e.taf == nil ? Words.Record.Event.haltedAll : Words.Record.Event.halted, Words.Record.Event.haltedDetail)
        case "resumed": return (e.taf == nil ? Words.Record.Event.resumedAll : Words.Record.Event.resumed, Words.Record.Event.resumedDetail)
        case "knocked": return (Words.Record.Event.knocked(who: "\(who)", door: "\(door)"), Words.Record.Event.knockedDetail)
        case "knock_done": return (Words.Record.Event.knockDone(who: "\(who)"), Words.Record.Event.knockDoneDetail(door: "\(door)"))
        case "knock_ignored": return (Words.Record.Event.knockIgnored(who: "\(who)"), Words.Record.Event.knockIgnoredDetail(door: "\(door)"))
        case "paired": return (Words.Record.Event.paired(who: "\(who)"), Words.Record.Event.pairedDetail(door: "\(door)"))
        case "door_removed": return (Words.Record.Event.doorRemoved(door: "\(door)"), Words.Record.Event.doorRemovedDetail)
        default: return nil
        }
    }

    private func activityCalls() async -> [KIFFClient.ActivityCall]? {
        try? await kiff.activity()
    }

    // MARK: The remembered list (#91)

    /// The tafs last shown for this account, so the next launch shows them in its first
    /// frame. Names, states, colours and the Cards' summary: never a chat (docs/data.md).
    private struct RememberedList: Codable {
        var tenant: String?
        var ids: [String: UUID]
        var tafs: [Taf]
        var others: [Taf]?
        /// The list's order as last settled, so the next launch's first frame has the taf
        /// used last first (the 870 test).
        var order: [UUID]?
    }

    static let listKey = "tafs.list"

    private func rememberList() {
        guard mode == .kiff, let remembered else { return }
        let list = RememberedList(tenant: kiffTenant, ids: holderIDs, tafs: tafs, others: otherAgents, order: listOrder)
        if let data = try? JSONEncoder().encode(list) { remembered.set(data, forKey: Self.listKey) }
    }

    /// Shows the remembered list when it is this account's.
    private func showRememberedList() {
        guard let data = remembered?.data(forKey: Self.listKey),
              let list = try? JSONDecoder().decode(RememberedList.self, from: data),
              list.tenant == kiffTenant else { return }
        holderIDs = list.ids
        tafs = list.tafs
        listOrder = list.order ?? []
        otherAgents = list.others ?? []
        listLoaded = true
    }

    // MARK: Sample mode

    /// `-listSettlesOnReturn`: the app came back, and the sample's list settles with its last
    /// taf at the top.
    func settleSampleOnReturn() {
        guard Screenshots.listSettlesOnReturn, let last = listOrder.last else { return }
        listOrder = [last] + listOrder.dropLast()
    }

    // MARK: Your brief (Missions design v2.1, draft)

    /// "Your brief", in Needs you's place once there is one: tafs cloud's (`GET /v1/brief`, behind its
    /// `TAFS_MISSIONS` flag), or the sample's for screenshots (`-brief YES`). Nil: Needs you, as today.
    @Published private(set) var brief: TafsCloud.Brief?
    /// The label the brief is filtered to; nil is All.
    @Published private(set) var briefLabel: String?
    /// Decisions answered or put off here, until the next read drops them.
    @Published private(set) var briefSetAside: Set<String> = []
    /// The next move dismissed here: it isn't shown again for the same cases.
    @Published private(set) var nextMoveDismissed = false

    /// The tab's name: tafs cloud's ("Your brief") once there's a brief, else Needs you.
    var needsYouTabTitle: String {
        guard let words = brief?.words.tab, !words.isEmpty else { return Words.NeedsYou.title }
        return words
    }

    /// The brief's decisions still to answer here.
    var briefDecisions: [TafsCloud.Brief.Decision] { (brief?.decisions ?? []).filter { !briefSetAside.contains($0.id) } }

    /// How much of Needs you the brief doesn't show, matched item by item, never by number: a held call or a
    /// step the brief shows is matched by its `ref` (`hold:<id>`, `step:<handoff>`), and anything the brief
    /// can't carry (`others`) counts. Equal counts of different items still leave something to link to.
    /// `total` is tafs cloud's count as Home shows it: then the line is that, less what the brief shows of it, so a kind the app
    /// doesn't list is never left out. With no count from tafs cloud, the app's own sum, as before.
    nonisolated static func needsYouBeyondBrief(total: Int? = nil, items: [String], others: Int, brief: [TafsCloud.Brief.Decision]) -> Int {
        let shown = Set(brief.map { "\($0.ref.kind):\($0.ref.id)" })
        guard let total else { return items.filter { !shown.contains($0) }.count + others }
        return max(0, total - items.filter { shown.contains($0) }.count)
    }

    /// Needs you's count of what the brief doesn't show, under the brief: nothing waiting is ever out of
    /// reach. Nil when the brief shows it all.
    var briefNeedsYouLine: String? {
        let items = held.compactMap { $0.kiffID.map { "hold:" + $0 } } + yourSteps.map { "step:" + $0.handoff }
        let others = held.filter { $0.kiffID == nil }.count + cardUnitExceptions.count + unproven.count + coachWaiting.count
        // Home's own number (tafs cloud's count, less what was answered here), so Home, the tab and this line say one number.
        let beyond = Self.needsYouBeyondBrief(total: homeNeedsYou == nil ? nil : needsYouCount, items: items, others: others, brief: briefDecisions)
        return beyond > 0 ? Words.NeedsYou.count(count: beyond) : nil
    }

    /// Reads the brief for the label chosen: the sample's for screenshots, else tafs cloud's. The switch is
    /// the route itself: until tafs cloud serves `GET /v1/brief`, it answers 404 and there's no brief, so
    /// Needs you is as today. Any other failure keeps Needs you too: the brief never hides what waits.
    func loadBrief() async {
        if mode == .sample, Screenshots.brief {
            if brief == nil, briefLabel == nil { briefLabel = Screenshots.briefLabel }
            brief = .sample(label: briefLabel, urgent: Screenshots.briefUrgent)
            return
        }
        guard mode == .kiff else { brief = nil; return }
        let gen = accountGeneration
        // Only an answer takes the brief away, a 404 among them; a read that failed says nothing of it, and what's shown stays, so a
        // page somebody reads isn't swapped for Needs you by one dropped request.
        func answered(_ label: String?) async -> (read: TafsCloud.Brief?, ok: Bool) {
            do { return (try await cloud.brief(label: label), true) }
            catch let error as TafsCloud.CloudError where error.status == 404 { return (nil, true) }
            catch { return (nil, false) }
        }
        let read = await answered(briefLabel)
        guard gen == accountGeneration, read.ok else { return }
        let drawn: (TafsCloud.Brief?) -> TafsCloud.Brief? = { $0.flatMap { $0.decisions.isEmpty && $0.done.isEmpty && $0.nextMove == nil ? nil : $0 } }
        // Narrowed to a label that has nothing left in it: the whole brief is read, as Windows' does, never Needs you in its place.
        if read.read != nil, drawn(read.read) == nil, briefLabel != nil {
            let whole = await answered(nil)
            guard gen == accountGeneration, whole.ok else { return }
            briefLabel = nil
            brief = drawn(whole.read)
            return
        }
        brief = drawn(read.read)
    }

    /// Where a decision is answered: the route it already has, where its own signed answer is given. A held
    /// call opens on its own card with **no answer chosen**: an answer chosen in advance is the notification's
    /// path, where an unlock seconds before counts as the Face ID, and the brief never takes it. The person
    /// approves on KIFF's own card, with Face ID asked there. Nothing is answered from the brief.
    nonisolated static func destination(of decision: TafsCloud.Brief.Decision, answer: TafsCloud.Brief.Answer) -> String {
        // A taf whose scheduled check keeps failing (`check`): "Open the taf" opens its page, from tafs
        // cloud's id for it. Without one, Needs you.
        if decision.ref.kind == "check" { return decision.ref.taf.isEmpty ? "needs-you" : "taf:" + decision.ref.taf }
        // An app's sign-in that ended (`connection`): "Sign in again" opens Connect apps, where that app's row signs in
        // again, as Android's. Nothing is sent or drawn over the brief.
        if decision.ref.kind == "connection" { return "connect-apps" }
        guard !decision.ref.id.isEmpty else { return "needs-you" }
        switch decision.ref.kind {
        case "hold":
            return AlertAnswers.destination(hold: decision.ref.id)
        case "step":
            return "step:" + decision.ref.id
        default:
            return "needs-you"
        }
    }

    func filterBrief(_ label: String?) async {
        briefLabel = label
        briefSetAside = []
        await loadBrief()
    }

    /// One tap answers one decision through the route it already has (design v2.1: a held call, a step, a
    /// connection, a proposal), where its own signed answer is given; nothing is signed from the brief
    /// itself. Draft: on the sample the card is set aside; the route is wired once tafs cloud's is live.
    func answerBrief(_ decision: TafsCloud.Brief.Decision, _ answer: TafsCloud.Brief.Answer) {
        guard mode == .kiff else { briefSetAside.insert(decision.id); return }
        open(Self.destination(of: decision, answer: answer))
    }

    /// "Later": the decision moves to the next brief (`POST /v1/brief/decisions/{id}/later`, wired once
    /// tafs cloud's route is live). Draft: set aside here.
    func laterBrief(_ decision: TafsCloud.Brief.Decision) {
        // An urgent decision can't be put off, whatever was sent: refused here as the card hides it.
        guard decision.later != nil, !decision.urgent else { return }
        guard mode == .kiff else { briefSetAside.insert(decision.id); return }
        let gen = accountGeneration
        Task {
            // Set aside only once tafs cloud has moved it; else it stays, to answer or try again.
            guard (try? await cloud.briefLater(decision.id)) != nil, gen == accountGeneration else { return }
            briefSetAside.insert(decision.id)
        }
    }

    /// Start the next move: Coach opens with it, where the person and Coach take it on.
    func startNextMove(_ move: TafsCloud.Brief.NextMove) {
        nextMoveDismissed = true
        guard mayUseCoach || mode == .sample else { return }
        setupDraft = move.words
        coachOpen = true
    }

    func dismissNextMove() { nextMoveDismissed = true }

    // MARK: Labels on the tafs list (Missions draft)

    /// The label the tafs list is filtered to; nil is All.
    @Published private(set) var listLabel: String?

    /// The account's labels as Home sends them (docs/labels.md), in the order to show them; none
    /// with no labelled taf, and the list draws no chips, as today.
    @Published private(set) var homeLabels: [TafsCloud.Brief.Label] = []
    /// Home's word for the first chip (`labels_words.all`).
    @Published private(set) var homeLabelsAll: String?

    /// The sample's labels, for screenshots only (`-brief YES`).
    private var sampleLabelled: Bool { mode == .sample && Screenshots.brief }

    /// Each taf's labels, in the account's order: Home's `labels` on the taf, or the sample's.
    func labels(of taf: Taf) -> [TafsCloud.Brief.Label] {
        if sampleLabelled {
            guard let key = templateOf[taf.id] else { return [] }
            return TafsCloud.Brief.sampleLabels.filter { $0.tafs.contains(key) }.map { $0.label }
        }
        guard let ids = cloudTaf(for: taf.id)?.labels, !ids.isEmpty else { return [] }
        return homeLabels.filter { ids.contains($0.id) }
    }

    /// The list's chips: each label with how many listed tafs carry it, and how many of them wait for the
    /// person (the amber dot), counted by tafs cloud; the sample counts its own.
    var listLabels: [TafsCloud.Brief.Label] {
        guard sampleLabelled else { return homeLabels }
        return TafsCloud.Brief.sampleLabels.map { entry in
            let tafs = listedTafs.filter { taf in templateOf[taf.id].map { entry.tafs.contains($0) } ?? false }
            var label = entry.label
            label.count = tafs.count
            label.waiting = tafs.filter { !heldCalls(for: $0.id).isEmpty }.count
            return label
        }.filter { $0.count > 0 }
    }

    /// The first chip's word: Home's, the brief's, or the app's own where neither sent one.
    var labelsAllWords: String {
        homeLabelsAll ?? brief.flatMap { $0.words.all.isEmpty ? nil : $0.words.all } ?? Words.Home.labelsAll
    }

    /// Home's first line: filtered to the chosen label, tafs cloud's line for it ("2 tafs working · Money").
    var listHeadline: String {
        listLabel.flatMap { id in listLabels.first { $0.id == id }?.headline } ?? workingWords
    }

    func filterList(_ label: String?) { listLabel = label }

    /// The tafs the list shows under its chip: all, or those carrying it. The order never changes; a
    /// label that's gone shows them all.
    func filtered(_ tafs: [Taf]) -> [Taf] {
        guard let listLabel, listLabels.contains(where: { $0.id == listLabel }) else { return tafs }
        return tafs.filter { labels(of: $0).contains { $0.id == listLabel } }
    }

    /// A mission's log, newest first: the sample's for screenshots; tafs cloud's route once it's on.
    func missionLog(_ mission: String) async -> TafsCloud.MissionLog? {
        if mode == .sample { return TafsCloud.Brief.sampleLog() }
        return try? await cloud.missionLog(mission)
    }

    func startSample() async {
        mode = .sample
        // The sample never reads KIFF: no count of an account's unread held calls carries into it.
        heldUnread = 0
        await loadSample()
        await loadBrief()
        save()
        if Screenshots.listSettlesOnReturn { settleListOrder() }
        if Screenshots.purchases {
            // The purchase screens at the App Store's prices: the sample's usage, which has the
            // store, is otherwise read only when Usage opens.
            purchases.showSample(Screenshots.products)
            await refreshUsage()
        }
        // `-screen coach`: Coach open over the sample, empty, for the reference set; `coach-chat`, mid-conversation.
        if Screenshots.coachChat, let thread = SampleScreens.coachThread { setupThread = thread }
        if Screenshots.coachCards { loadSampleCoachCards() }
        if Screenshots.trialInstall { loadSampleTrial() }
        if Screenshots.versionSheet { loadSampleVersionSheet() }
        // `-talksFirst YES` with it: tafs cloud's talks-first start on a phone that holds its approval key, so Coach's box
        // is open before any tool is given (`coachTalksFirst`, unchanged). Nothing is sent: the sample's Coach never starts.
        if Screenshots.coach, Screenshots.talksFirst {
            coachStart = TafsCloud.CoachStart.read(Data(Screenshots.talksFirstStart.utf8))
            sessionHasApprovalKey = true
        }
        if Screenshots.coach { coachOpen = true }
    }

    // MARK: Starting a taf

    /// Signed in, a new taf starts in Coach mode (`startNewTaf()`). The sample has no form for
    /// one (its old form is gone, as on Android), so it has no + either.
    var canStartTafs: Bool { mode == .kiff }

    /// Starts one of the sample's tafs with its Card: the sample's own data, and its tests.
    @discardableResult
    func start(_ draft: TafDraft, confirm: Bool = true) async -> Taf? {
        if confirm {
            do {
                _ = try await signer.sign(answer: .approveOnce, heldID: "card-\(UUID().uuidString)", reason: Words.Card.issuePrompt(taf: "\(draft.name)"))
            } catch {
                lastError = Words.Card.cardNotIssued + ApprovalReadiness.notApproved(error, kind: Biometry.kind)
                return nil
            }
        }
        let expires = Calendar.current.date(byAdding: .month, value: 3, to: clock()) ?? clock()
        let taf = Taf(
            name: draft.name, job: draft.job, tools: draft.tools,
            colorIndex: tafs.count,
            card: Card(rules: draft.rules, issuedBy: ownerName, expires: expires),
            state: .working, now: Words.Taf.Now.starting
        )
        tafs.insert(taf, at: 0)
        if let key = draft.templateKey { templateOf[taf.id] = key }
        log(taf.id, .started, Words.Record.started(taf: taf.name), Words.Record.cardIssuedBy(owner: "\(ownerName)"))
        save()
        return taf
    }

    // MARK: Runs

    /// The tafs whose Run now request is on its way, so a second tap starts nothing.
    @Published private(set) var runsInFlight: Set<String> = []
    /// A Run now that started no run, by taf: tafs cloud's words for it (its check found nothing
    /// new), shown under the button until the next one.
    @Published private(set) var runNowWords: [String: String] = [:]

    /// Runs a taf now, outside its schedule. Returns the run's session; nil when it didn't
    /// start, or when a run request for it is already on its way.
    /// "Did this happen?": the money calls whose outcome KIFF can't prove, newest first.
    @Published private(set) var unproven: [KIFFClient.Unproven] = []

    /// Reads "Did this happen?" from KIFF, for someone who answers held calls.
    func loadUnproven() async {
        guard mode == .kiff, mayAnswerHolds else { return }
        let gen = accountGeneration
        do {
            let calls = try await kiff.didThisHappen()
            guard gen == accountGeneration else { return }
            unproven = calls
        } catch {
            // Read again on the next refresh; nothing is answered from a stale list.
        }
    }

    /// The owner's answer behind Face ID, signed like an approval: "No" gives the Card its
    /// room back, "Yes" keeps it counted. The first answer stands.
    func answerHappened(_ call: KIFFClient.Unproven, happened: Bool) async -> Bool {
        guard mode == .kiff, sessionHasKey, let tenant = kiffTenant else {
            lastError = Words.SignIn.againToSign
            return false
        }
        let gen = accountGeneration
        do {
            _ = try await signer.sign(Data("tafs.happened.v1|\(tenant)|\(call.proposal)|\(happened ? "yes" : "no")".utf8),
                                      reason: happened ? Words.NeedsYou.Prompt.happened(title: "\(call.title)") : Words.NeedsYou.Prompt.didNotHappen(title: "\(call.title)"), grants: true)
        } catch { return false }
        guard gen == accountGeneration else { return false }
        let signer = self.signer
        kiff.tenant = tenant
        kiff.setupSigner = { try signer.signConfirmed($0) }
        defer { kiff.setupSigner = nil }
        do {
            try await kiff.answerHappened(call.proposal, happened: happened)
        } catch {
            lastError = Words.NeedsYou.Refused.other(why: "\(error.localizedDescription)")
            return false
        }
        unproven.removeAll { $0.proposal == call.proposal }
        await loadUnproven()
        return true
    }

    // MARK: A computer's asks (design/add-this-mac.md)

    /// What the phone shows for an ask before it signs it, read from what the ask names, with the frame the phone already has
    /// for that act: the draft for a confirm, the version and its draft for a switch or live. An act with no frame here (a new
    /// Card, extra room, going back, a trial), or one that couldn't be read, is drawn as one this phone can't approve:
    /// Decline only, so the phone never signs what it doesn't show. As Android's `AskFrame`.
    enum AskFrame: Equatable {
        case draft(KIFFClient.AgentDraft)
        case version(note: String?, draft: KIFFClient.AgentDraft?)
        /// A switch whose Card this yes doesn't sign (`ready` didn't say `together`): its note, and that the Card comes next for a
        /// yes of its own, with none of the Card's lines above this one, which doesn't sign them.
        case versionCardNext(note: String?)
        /// A version whose yes signs no draft (tafs cloud's `ready` names none): the taf's Cards in force stay as they are, every one
        /// KIFF holds for its agent, each in KIFF's own lines (`KIFFClient.cardLinesInForce`), drawn under "Unchanged".
        case versionKept(note: String?, kept: [[String]])
        /// A version tafs cloud can't make ready for its yes (`ready`'s 409, with its words): those words, and Decline alone.
        case versionRefused(note: String?, words: String)
        /// A held call's Approve once: the call as Needs you's own read of KIFF has it, never the computer's copy.
        case held(HeldCall)
        /// Coach's tools step: KIFF's own lines for this phone's own first start, never the computer's copy.
        case lines([String])
        /// A connection's approve (3.1): the grant as this phone's own read of planque has it, never the computer's copy.
        case grant(PlanqueClient.Grant)
        /// A new sign-in a computer asks for (3.1): the grant and the list of connections it brings back, both as this phone's
        /// own read of planque has them, never the computer's copy; drawn only when this phone's hash of that list is the ask's.
        case fresh(PlanqueClient.Grant, [FreshMove])
        /// The account a computer's new sign-in landed on (3.1): the grant and its account, mode and list as this phone's own
        /// read of planque has them, drawn only when this phone's own hash of them is the ask's.
        case landed(PlanqueClient.Grant, FreshLandedView)
    }

    /// The asks waiting on this phone, and each one's frame by its id; none for an ask with no frame.
    @Published private(set) var asks: [Ask] = []
    @Published private(set) var askFrames: [String: AskFrame] = [:]
    /// The asks for a switch whose frame draws the draft tafs cloud made ready to be signed with it (`ready` said `together`):
    /// one Face ID answers both, the switch and that draft at that version (docs/secure-connection.md).
    private(set) var askTogether: [String: TafsCloud.VersionReady] = [:]
    /// Why the last answer to an ask didn't go through, in words.
    @Published private(set) var askError: String?
    /// What came of the last "This wasn't me": that computer signed out, or still signed in with the way to Devices.
    @Published private(set) var notMeOutcome: String?

    /// The name of the taf tafs cloud knows by `cloudID`, as this phone lists it; nil for one it doesn't list.
    func askTafName(_ cloudID: String) -> String? {
        guard let id = cloudTafs.first(where: { $0.value.id == cloudID }).flatMap({ holderIDs[$0.key] }) else { return nil }
        return tafs.first { $0.id == id }?.name
    }

    /// What `ask` asks for, when this phone has a screen for it; nil draws it as one a phone can't approve.
    func askAct(_ ask: Ask) -> AskAct? {
        Asks.act(ask, kiff: kiff.baseURL, tafs: cloud.baseURL, gateway: kiff.gatewayURL, planque: planque.baseURL)
    }

    /// Reads this phone's open asks again (`GET /v1/me/asks?for=me`), each with its frame. One read that fails leaves the
    /// list as it was.
    func loadAsks() async {
        guard mode == .kiff else { return }
        let gen = accountGeneration
        guard let read = try? await kiff.asksForMe() else {
            if gen == accountGeneration { asksUnread = true }
            return
        }
        landedWhyRead = [:]
        var frames: [String: AskFrame] = [:]
        var unchecked: Set<String> = []
        var together: [String: TafsCloud.VersionReady] = [:]
        for ask in read { if let frame = await askFrame(ask, unchecked: &unchecked, together: &together) { frames[ask.id] = frame } }
        guard gen == accountGeneration else { return }
        askFrames = frames
        askTogether = together
        askUnchecked = unchecked
        askLandedWhy = landedWhyRead
        asks = read
        asksUnread = false
    }

    /// The asks for a connection whose digest this phone couldn't work out over planque's own words: no frame, and the card says
    /// so (`approval.digest_unchecked`) in place of "can't be approved here".
    @Published private(set) var askUnchecked: Set<String> = []
    /// A computer's landed yes this phone draws no Approve for, by its ask, with why in the shared words: what it read changed
    /// or doesn't match the computer's hash, the hold ran out, or the grant couldn't be read. Each its own words, never "nothing
    /// to approve".
    @Published private(set) var askLandedWhy: [String: String] = [:]
    private var landedWhyRead: [String: String] = [:]

    private func askFrame(_ ask: Ask, unchecked: inout Set<String>, together: inout [String: TafsCloud.VersionReady]) async -> AskFrame? {
        guard let act = askAct(ask) else { return nil }
        do {
            switch act {
            case .confirmDraft(let id):
                // KIFF confirms the version the body names, and `as` or `hold` would install a trial or the version too: the
                // body may name only the draft version that's drawn, and nothing more.
                guard let fields = Asks.bodyFields(ask), fields.keys.allSatisfy({ $0 == "version" }),
                      let named = (fields["version"] as? String) ?? (fields["version"] as? NSNumber)?.stringValue else { return nil }
                let draft = try await kiff.draft(id: id)
                guard let cards = draft.cards, draft.version == named else { return nil }
                // A taf with no app: its Cards read and none, still a draft at the version named, is approved as the phone's own
                // Coach approves it (the shared table's N1). Cards unread (null or absent) get no frame (N2), and nor does a draft
                // signed or ended another way.
                if cards.isEmpty, draft.status != "draft" { return nil }
                return .draft(draft)
            // A switch's `stop_blocking` or `redraft`, and going live's `check`, aren't drawn: a body that asks for any of
            // them, or for anything else, gets no frame.
            case .switchTo(let taf, let n):
                guard Asks.asksOnlyTheAct(ask, known: ["stop_blocking", "redraft"]) else { return nil }
                // A switch that drafts its Card again isn't signed with it; any other asks tafs cloud for the draft it would take
                // with it, and draws that one.
                if Asks.bodyFields(ask)?["redraft"] as? Bool != true {
                    switch await askVersionReady(taf: taf, n: n) {
                    case .unread: return nil
                    case .refused(let words): return try await askVersionRefused(taf: taf, n: n, words: words)
                    case .ready(let ready):
                        if let (frame, ready) = try await askVersionTogether(taf: taf, n: n, ready: ready) {
                            together[ask.id] = ready
                            return frame
                        }
                        if (ready.draft ?? "").isEmpty { return try await askVersionKept(taf: taf, n: n) }
                    }
                }
                let alone = try await askVersionFrame(taf: taf, n: n)
                // A Card confirmed already has had its yes, so no other comes: its lines are drawn as before.
                if case .version(let note, let card?)? = alone, !card.confirmed { return .versionCardNext(note: note) }
                return alone
            case .live(let taf, let n):
                guard Asks.asksOnlyTheAct(ask, known: ["check"]) else { return nil }
                switch await askVersionReady(taf: taf, n: n) {
                case .unread: return nil
                case .refused(let words): return try await askVersionRefused(taf: taf, n: n, words: words)
                case .ready(let ready) where (ready.draft ?? "").isEmpty: return try await askVersionKept(taf: taf, n: n)
                case .ready: return try await askVersionFrame(taf: taf, n: n)
                }
            case .approveOnce(let id):
                // Needs you's own read of KIFF, by the hold's id; a hold this phone can't approve whole gets no frame.
                guard let call = held.first(where: { $0.kiffID == id }), Self.askableHeld(call, now: clock()),
                      holderName(call.tafID) != nil else { return nil }
                return .held(call)
            case .coachTools:
                // Drawn from this phone's own start and KIFF's own lines for its draft, never from the ask: read first when
                // this phone hasn't read the start yet.
                // Nothing read yet: the whole setup once. With Coach there, only its tools are read, never `setupTaf` again.
                if setupTaf == nil, coachStart == nil, coachTools == nil { await loadSetup() }
                else if setupTaf != nil, coachTools == nil { await loadCoachTools() }
                return coachToolsAskFrame(ask)
            case .planqueGrant(let tenant, let id):
                // This phone's own read of planque, on its own account: a request nobody answered, its digest planque's, and
                // this phone's own approve body byte for byte the ask's. Anything else is Decline only.
                // KIFF closes the ask only on the approval key's signature: a phone without one draws Decline only.
                guard tenant == kiffTenant, sessionHasApprovalKey else { return nil }
                // Read by the ask's own digest (kiff/planque#1010): planque answers in the words that digest is of, which are
                // the computer's language when it reads planque in another, and this phone works the digest out again over
                // them. A digest planque refuses, or one that doesn't check here, is never drawn: the card says so.
                guard let fields = Asks.bodyFields(ask), let digest = fields["digest"] as? String, !digest.isEmpty else { return nil }
                planque.tenant = tenant
                let signer = self.signer
                let read: PlanqueClient.Grant?
                do {
                    read = try await planque.grant(id, digest: digest, signedBy: { try signer.signConfirmed($0) })
                } catch PlanqueClient.PlanqueError.server(let status, _, _) where status == 404 {
                    unchecked.insert(ask.id)
                    return nil
                }
                guard let checked = Self.askedGrant(read, digest: digest) else {
                    unchecked.insert(ask.id)
                    return nil
                }
                guard let grant = Self.grantAskFrame(checked, ask: ask, tenant: tenant, own: kiffTenant) else { return nil }
                // A profile's words are read here, as the phone's own approval card reads them, and drawn before Approve; unread,
                // Decline only.
                if grant.profile != nil {
                    await loadProfileWords(for: grant)
                    guard shownWords(for: grant) != nil else { return nil }
                }
                return .grant(grant)
            case .newCard, .extraRoom, .trialInstall:
                return nil
            case .planqueFresh(let tenant, let id):
                // This phone's own reads, on its own account: the grant by the ask's own digest, as a connection's approve is
                // read (planque answers in the words that digest is of, the computer's language when it reads planque in
                // another), its approve body byte for byte the ask's; and, read alone, the list the new sign-in brings back,
                // whose hash this phone works out itself and holds to the ask's. Anything else is Decline only. KIFF closes the
                // ask only on the approval key's signature.
                guard tenant == kiffTenant, sessionHasApprovalKey else { return nil }
                guard let parts = Asks.freshParts(ask.body),
                      let fields = (try? JSONSerialization.jsonObject(with: parts.approve)) as? [String: Any],
                      let digest = fields["digest"] as? String, !digest.isEmpty else { return nil }
                planque.tenant = tenant
                let signer = self.signer
                let read: PlanqueClient.Grant?, alone: PlanqueClient.Grant?
                do {
                    read = try await planque.grant(id, digest: digest, signedBy: { try signer.signConfirmed($0) })
                    alone = try await planque.grantAlone(id, signedBy: { try signer.signConfirmed($0) })
                } catch PlanqueClient.PlanqueError.server(let status, _, _) where status == 404 {
                    unchecked.insert(ask.id)
                    return nil
                }
                guard let checked = Self.askedGrant(read, digest: digest),
                      let framed = Self.freshAskFrame(checked, moves: alone?.id == id ? alone?.freshMoves : nil, ask: ask, tenant: tenant, own: kiffTenant) else {
                    unchecked.insert(ask.id)
                    return nil
                }
                let grant = framed.0, moves = framed.1
                if grant.profile != nil {
                    await loadProfileWords(for: grant)
                    guard shownWords(for: grant) != nil else { return nil }
                }
                return .fresh(grant, moves)
            case .planqueLanded(let tenant, let id):
                // As a new sign-in's ask: the grant by the ask's own digest, its approve body byte for byte the ask's, and, read
                // alone, the account it landed on, whose hash this phone works out itself and holds to the ask's.
                guard tenant == kiffTenant, sessionHasApprovalKey else { return nil }
                guard let parts = Asks.landedParts(ask.body),
                      let fields = (try? JSONSerialization.jsonObject(with: parts.approve)) as? [String: Any],
                      let digest = fields["digest"] as? String, !digest.isEmpty else { return nil }
                planque.tenant = tenant
                let signer = self.signer
                let read: PlanqueClient.Grant?, alone: PlanqueClient.Grant?
                do {
                    read = try await planque.grant(id, digest: digest, signedBy: { try signer.signConfirmed($0) })
                    alone = try await planque.grantAlone(id, signedBy: { try signer.signConfirmed($0) })
                } catch {
                    // Not read: said so, never as nothing to approve.
                    landedWhyRead[ask.id] = Words.Connect.approveNotRead(why: Words.Error.onOurSide)
                    return nil
                }
                guard let checked = Self.askedGrant(read, digest: digest) else {
                    unchecked.insert(ask.id)
                    return nil
                }
                let view = alone?.id == id ? alone?.freshLanded : nil
                guard let framed = Self.landedAskFrame(checked, view: view, ask: ask, tenant: tenant, own: kiffTenant, now: clock()) else {
                    landedWhyRead[ask.id] = Self.landedAskWhy(view, now: clock())
                    return nil
                }
                if framed.0.profile != nil {
                    await loadProfileWords(for: framed.0)
                    guard shownWords(for: framed.0) != nil else { return nil }
                }
                return .landed(framed.0, framed.1)
            }
        } catch {
            return nil
        }
    }

    /// The grant a computer's connection ask is drawn from (3.1): this phone's own read of it, on its own account, a request
    /// nobody answered whose digest is planque's, and this phone's own approve body byte for byte the ask's. Else none:
    /// Decline only.
    /// The grant planque answered for an ask's digest, only where this phone worked that same digest out again over the words
    /// that came (`digestMatches`): never one whose words it couldn't check, nor another digest than the ask's.
    static func askedGrant(_ read: PlanqueClient.Grant?, digest: String) -> PlanqueClient.Grant? {
        guard let read, read.digestMatches, read.digest == digest else { return nil }
        return read
    }

    /// Why a computer's landed yes has no Approve here, once its grant was read: its hold ran out (`until` past), else what
    /// this phone read changed or isn't what the computer hashed, or planque no longer holds it. The shared words for each.
    nonisolated static func landedAskWhy(_ view: FreshLandedView?, now: Date) -> String {
        if let until = view?.until, until <= now { return Words.Connect.landedExpired }
        return Words.Connect.landedChanged
    }

    /// The account a computer's new sign-in landed on, drawn only as this phone reads it: its own account's grant, read by the
    /// ask's digest, its digest checked, the approve body the ask carries byte for byte this phone's own; and the account, mode
    /// and list read alone, drawable, with this phone's own hash of them the ask's (`FreshLanded.sha256`). Nil otherwise.
    static func landedAskFrame(_ grant: PlanqueClient.Grant?, view: FreshLandedView?, ask: Ask, tenant: String, own: String?,
                               now: Date = Date()) -> (PlanqueClient.Grant, FreshLandedView)? {
        // A hold past planque's own end draws no Approve for a yes that can't count (`landedAskWhy` says it waited too long).
        if let until = view?.until, until <= now { return nil }
        guard let grant, let view, let own, tenant == own, grant.digestMatches, view.drawable,
              let parts = Asks.landedParts(ask.body), (try? PlanqueClient.askedApproveBody(grant)) == parts.approve,
              FreshLanded.sha256(account: view.vendorAccount, mode: view.mode, moves: view.list) == parts.landed else { return nil }
        return (grant, view)
    }

    /// A computer's new sign-in, drawn only as this phone reads it: its own account's grant, read by the ask's digest, one
    /// planque signs in again fresh, its digest checked, the approve body the ask carries byte for byte this phone's own; and
    /// the list of what it brings back (`moves`, from the grant read alone, the one read that carries it) non-empty, with this
    /// phone's own hash of it the ask's (`FreshMoves.sha256`, as planque works it out). Nil otherwise.
    static func freshAskFrame(_ grant: PlanqueClient.Grant?, moves: [FreshMove]?, ask: Ask, tenant: String, own: String?) -> (PlanqueClient.Grant, [FreshMove])? {
        guard let grant, let own, tenant == own, grant.reconnectsFresh, grant.digestMatches,
              let parts = Asks.freshParts(ask.body), (try? PlanqueClient.askedApproveBody(grant)) == parts.approve,
              let moves, !moves.isEmpty, FreshMoves.sha256(moves) == parts.with else { return nil }
        return (grant, moves)
    }

    static func grantAskFrame(_ grant: PlanqueClient.Grant?, ask: Ask, tenant: String, own: String?) -> PlanqueClient.Grant? {
        guard let grant, let own, tenant == own, grant.status == "pending", grant.digestMatches,
              (try? PlanqueClient.askedApproveBody(grant)) == Data(ask.body.utf8) else { return nil }
        return grant
    }

    /// Whether a computer's ask may draw `call` for Approve once: one the phone approves whole, here and now. Never a purchase
    /// or one that can't be read, a sign-in fill (its release), a held install (its taf's card), one read only in part, one
    /// over a total, or one past its end: each is Decline only.
    nonisolated static func askableHeld(_ call: HeldCall, now: Date) -> Bool {
        call.approvableOnce && call.purchase == nil && call.purchaseBinding == nil && call.purchaseUnreadable != true
            && call.needsRelease != true
            && call.heldInstall != true && call.partlyRead != true && call.expiresAt > now
    }

    /// A computer's ask for Coach's tools step, drawn only as this phone's own first start would sign it: no Coach yet, a start
    /// that signs the batch and the draft together and passes its own checks, KIFF's own lines for the draft in hand (this
    /// phone's check of its exact bytes), and the ask's batch the very JSON of this start's. Its frame is KIFF's lines; anything
    /// else, no frame, so Decline only. As Android's `coachToolsAsked`.
    func coachToolsAskFrame(_ ask: Ask) -> AskFrame? {
        if setupTaf != nil { return coachToolsAskFrameAfter(ask, coachTools) }
        guard let start = coachStart, start.startable, start.together else { return nil }
        // As this phone's own start signs it (startSetup): where tafs cloud draws the step, both its checks hold.
        if start.cardStep(face: Biometry.isFace), !start.cardStepSigns || !start.batchSigns(mcp: coachMCP) { return nil }
        guard let own = start.connect.flatMap({ try? JCS.canonical($0.body) }),
              let asked = try? JCS.canonical(Data(ask.body.utf8)), asked == own,
              let lines = coachDraftSigns(start)?.flatMap({ $0 }).filter({ !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }),
              !lines.isEmpty else { return nil }
        return .lines(lines)
    }

    /// A computer's ask for Coach's tools step once Coach exists, drawn only as this phone's own Give gives it
    /// (`giveCoachTools`): tafs cloud's step to give, with its batch and its Cards' draft, passing the phone's own checks (the
    /// batch only the step's tools, the Card step where it's marked, every Card worded), and the asked batch the very JSON of
    /// the step's. Its frame is the step's Cards in KIFF's words. A batch alone, or another one, has no frame: Decline only.
    /// As Android's `coachToolsAskedAfter`.
    func coachToolsAskFrameAfter(_ ask: Ask, _ tools: TafsCloud.CoachTools?) -> AskFrame? {
        guard let tools, tools.toGive, tools.draftSigns, tools.batchSigns(mcp: coachMCP), let card = tools.card,
              let batch = tools.together?.connect?.body ?? tools.connect?.body,
              !KIFFClient.cardsUnworded(body: card.body, drawn: card.cards.map(\.lines)),
              let own = try? JCS.canonical(batch), let asked = try? JCS.canonical(Data(ask.body.utf8)), asked == own
        else { return nil }
        let lines = card.cards.flatMap(\.lines).filter { !KIFFMapping.showsNothing($0) }
        return lines.isEmpty ? nil : .lines(lines)
    }

    /// Approves a computer's ask for Coach's tools step through this phone's own first start, as `startSetup` sends it: one
    /// Face ID named `reason`, then the asked batch's own bytes naming the ask and the start's draft, under one signature; then
    /// tafs cloud starts Coach. Only while a fresh read of the start draws the very frame the person saw. As Android's.
    private func approveCoachToolsAsk(_ ask: Ask, reason: String) async -> Bool {
        guard let drawn = askFrames[ask.id], case .lines = drawn, mode == .kiff, sessionHasKey, let tenant = kiffTenant else { return false }
        askError = nil
        let gen = accountGeneration
        // The start is read again first, as startSetup reads it: what's signed is this read's, and only while it draws the
        // same lines for the same batch as the frame the person saw. Anything else is drawn again, with nothing asked or sent.
        await loadSetup()
        guard gen == accountGeneration else { return false }
        guard let now = coachToolsAskFrame(ask), now == drawn else {
            askError = coachToolsAskFrame(ask) == nil ? Words.Approval.askCantApproveHere : Words.Version.outOfDateCard
            await loadAsks()
            return false
        }
        // Coach exists (and the read leaves no first start): the step is given through this phone's own Give, behind its own
        // Face ID, with the asked batch, held to the frame the person saw.
        if setupTaf != nil {
            let given = await giveCoachTools(asked: ask, drawn: drawn)
            // Give stopped before anything went with no words of its own: nothing was sent, as Android says it.
            if !given { askError = coachToolsError ?? Words.Common.notSentUnconfirmed }
            await loadAsks()
            return given
        }
        guard let start = coachStart else {
            askError = Words.Approval.askCantApproveHere
            await loadAsks()
            return false
        }
        do {
            _ = try await signer.sign(Data("tafs.ask.v1|\(tenant)|\(ask.id)".utf8), reason: reason, grants: true)
        } catch { return false }
        guard gen == accountGeneration else { return false }
        let signer = self.signer
        kiff.tenant = tenant
        kiff.setupSigner = { try signer.signConfirmed($0) }
        defer { kiff.setupSigner = nil }
        // As startSetup: a phone with no approval key gives KIFF its key now, under the same Face ID; one KIFF doesn't hold
        // sends nothing.
        if !sessionHasApprovalKey { await registerApprovalKey() }
        guard gen == accountGeneration else { return false }
        if approvalKeyUnheld {
            askError = approvalKeyRefused()
            return false
        }
        do {
            guard let started = try await startCoachTogether(start, tenant: tenant, gen: gen, asked: ask) else { return false }
            setupTaf = started
        } catch {
            askError = Words.NeedsYou.Refused.other(why: "\(error.localizedDescription)")
            return false
        }
        // As this phone's own start: its connections, Coach's thread and Coach's tools are read again.
        await refreshConnections()
        await loadSetupThread()
        await loadCoachTools()
        await loadAsks()
        return true
    }

    /// A computer's ask for a switch whose Card one signature can take with it: tafs cloud's `ready` names the draft and its
    /// version, and the frame draws that draft as KIFF serves it, at that version, with Cards to read and a job it can draw.
    /// Nil where it can't (not `together`, unread, moved, or nothing to draw): the frame is then as before, with two yeses.
    private func askVersionTogether(taf: String, n: Int, ready: TafsCloud.VersionReady) async throws -> (AskFrame, TafsCloud.VersionReady)? {
        guard ready.together,
              let id = ready.draft, !id.isEmpty, let at = ready.version,
              let version = try await cloud.versionState(taf).versions.first(where: { $0.n == n }) else { return nil }
        let draft = try await kiff.draft(id: id)
        guard draft.version == at, draft.status == "draft", !(draft.cards ?? []).isEmpty, !draft.jobUnshown else { return nil }
        return (.version(note: Self.askNote(version.note), draft: draft), ready)
    }

    /// A version's note wherever the app draws it, on a computer's ask, the install sheet and the taf's own version screens: as KIFF's lines are (`visibleLines`), its line breaks kept and
    /// the marks that hide or turn text taken out, and one that shows nothing (`showsNothing`) is no note, as Android's.
    nonisolated static func askNote(_ note: String?) -> String? {
        guard let note, !KIFFMapping.showsNothing(note) else { return nil }
        return KIFFMapping.visibleLines(note)
    }

    /// Whether a yes may be given under `frame`: never where a job signed with its draft can't be drawn, where the card names no
    /// taf ("The taf's Card"), or where tafs cloud can't make a version ready. The card draws no Approve for these
    /// (`ComputerAskCard.heading`), and `approveAsk` sends nothing for them.
    nonisolated static func askSignable(_ frame: AskFrame) -> Bool {
        switch frame {
        case .draft(let draft): return !draft.jobUnshown && !draft.namesNoTaf
        // A version's heading names its taf and number from the act itself, so only a job it can't draw takes the yes away.
        case .version(_, let draft?): return !draft.jobUnshown
        case .versionRefused: return false
        default: return true
        }
    }

    /// What tafs cloud's `ready` said of a version before a computer's ask for it is drawn, asked as this phone's person: as often
    /// as it's drawn, it changes nothing. A 409 with words is that it can't be made ready; anything else unread is no frame,
    /// Decline alone, and the next read asks again. As Android's `askFrame` for a version.
    enum VersionReadiness: Equatable {
        case ready(TafsCloud.VersionReady)
        case refused(String)
        case unread
    }

    private func askVersionReady(taf: String, n: Int) async -> VersionReadiness {
        do {
            return .ready(try await cloud.versionReady(taf, version: n))
        } catch let error as TafsCloud.CloudError where error.status == 409 {
            let words = KIFFMapping.shownText(error.words ?? "")
            return words.isEmpty ? .unread : .refused(words)
        } catch {
            return .unread
        }
    }

    /// A version tafs cloud can't make ready: its note, and tafs cloud's words, with Decline alone.
    private func askVersionRefused(taf: String, n: Int, words: String) async throws -> AskFrame? {
        let note = Self.askNote(try await cloud.versionState(taf).versions.first(where: { $0.n == n })?.note)
        return .versionRefused(note: note, words: words)
    }

    /// A version whose yes signs no draft: the Cards in force stay, every one KIFF holds for the taf's agent, read from KIFF and
    /// never from another's list of them. None read, none there, or one KIFF gives no lines for: no frame, so Decline alone.
    private func askVersionKept(taf: String, n: Int) async throws -> AskFrame? {
        guard let version = try await cloud.versionState(taf).versions.first(where: { $0.n == n }),
              let agent = cloudTafs.first(where: { $0.value.id == taf })?.key, !agent.isEmpty,
              let kept = try? await kiff.cardLinesInForce(agent: agent),
              !kept.isEmpty, !kept.contains(where: { $0.isEmpty }) else { return nil }
        return .versionKept(note: Self.askNote(version.note), kept: kept)
    }

    private func askVersionFrame(taf: String, n: Int) async throws -> AskFrame? {
        guard let version = try await cloud.versionState(taf).versions.first(where: { $0.n == n }) else { return nil }
        var draft: KIFFClient.AgentDraft?
        if let id = version.draft, !id.isEmpty {
            let read = try await kiff.draft(id: id)
            guard !(read.cards ?? []).isEmpty else { return nil }
            draft = read
        }
        // Nothing to draw (no note, no Cards): the title alone is no frame, so it offers Decline only.
        let note = Self.askNote(version.note)
        if draft == nil, note == nil { return nil }
        return .version(note: note, draft: draft)
    }

    /// Approves `ask`: the stored request, sent by this phone byte for byte, signed with the approval key (else the device
    /// key) behind a Face ID named `reason`, and naming the ask. KIFF's acts go to KIFF; a version's go to tafs cloud. One with
    /// no frame drawn is never sent. False when it didn't go through, why in `askError`.
    func approveAsk(_ ask: Ask, reason: String) async -> Bool {
        // A held call's Approve once is Needs you's own answer, behind its own prompt, over KIFF's record of the call,
        // naming the ask: the phone never signs the computer's bytes.
        if case .approveOnce? = askAct(ask), case .held(let drawn)? = askFrames[ask.id] {
            askError = nil
            // The hold as the phone holds it now, not as the frame drew it: one gone, changed past what a computer may
            // ask, or past its end reaches no Face ID. KIFF would refuse it anyway; this says so first.
            guard let call = held.first(where: { $0.kiffID == drawn.kiffID }), Self.askableHeld(call, now: clock()) else {
                askError = Words.Approval.askCantApproveHere
                await loadAsks()
                return false
            }
            await answer(call, with: .approveOnce, ask: ask.id)
            let done = !held.contains(where: { $0.kiffID == call.kiffID })
            if !done, let why = lastError { askError = why }
            await loadAsks()
            return done
        }
        if case .coachTools? = askAct(ask) { return await approveCoachToolsAsk(ask, reason: reason) }
        if case .planqueFresh(_, let id)? = askAct(ask) {
            // A new sign-in, as this phone's own sheet signs one: over the list it drew, never planque's hash or the computer's.
            guard case .fresh(let drawn, let moves)? = askFrames[ask.id], drawn.id == id else { return false }
            askError = nil
            let connected = await connect(grantID: id, shown: drawn.digest, fresh: true, freshMoves: moves, ask: ask)
            if connected == nil, let why = lastError { askError = why }
            await loadAsks()
            return connected != nil
        }
        if case .planqueLanded(_, let id)? = askAct(ask) {
            guard case .landed(let drawn, let view)? = askFrames[ask.id], drawn.id == id else { return false }
            askError = nil
            let done = await approveLandedAsk(drawn, view: view, ask: ask)
            if !done, let why = lastError { askError = why }
            await loadAsks()
            return done
        }
        if case .planqueGrant(_, let id)? = askAct(ask) {
            // Through the connection's own approval, as this phone's own card would approve it: its Face ID, its vendor
            // sign-in, here. The grant's digest is the one drawn.
            guard case .grant(let drawn)? = askFrames[ask.id], drawn.id == id else { return false }
            askError = nil
            let connected = await connect(grantID: id, shown: drawn.digest, ask: ask)
            if connected == nil, let why = lastError { askError = why }
            await loadAsks()
            return connected != nil
        }
        // planque's grant approve is never sent to KIFF or tafs cloud: it has its own way to planque, or none.
        // What the card draws no Approve for is never sent, whatever the screen did.
        if let frame = askFrames[ask.id], !Self.askSignable(frame) { return false }
        guard let act = askAct(ask), !act.onPlanque, askFrames[ask.id] != nil, mode == .kiff, sessionHasKey, let tenant = kiffTenant,
              let parts = URLComponents(string: ask.url) else { return false }
        let path = parts.percentEncodedPath
        let body = Data(ask.body.utf8)
        askError = nil
        let gen = accountGeneration
        // What was drawn when Approve was pressed, taken before Face ID: a read of the asks while its prompt is up (coming back to
        // the app, another ask arriving) can draw a newer draft, and the yes signs what its person read, never that one. If the
        // draft moved, tafs cloud refuses the pair by name.
        let drawnFrame = askFrames[ask.id]
        let drawnPair = askTogether[ask.id]
        do {
            _ = try await signer.sign(Data("tafs.ask.v1|\(tenant)|\(ask.id)".utf8), reason: reason, grants: true)
        } catch { return false }
        guard gen == accountGeneration else { return false }
        let signer = self.signer
        let approval = sessionHasApprovalKey
        let sign: (Data) throws -> String = { approval ? try signer.signApprovalConfirmed($0) : try signer.signConfirmed($0) }
        do {
            kiff.tenant = tenant
            if act.onKIFF {
                _ = try await kiff.answerAsk(path: path, body: body, ask: ask.id, signedBy: { try sign($0) })
            } else if case .switchTo? = askAct(ask), let ready = drawnPair,
                      case .version(_, let drawn?)? = drawnFrame, drawn.id == ready.draft, drawn.version == ready.version {
                // The switch and the draft drawn from KIFF, at the version drawn, under the one Face ID above: the confirm's hash
                // is written from what was drawn, never from tafs cloud's answer, and nothing else is signed.
                try await cloud.answerAskTogether(path: path, body: body, ask: ask.id, tenant: tenant, draft: drawn.id,
                                                  version: drawn.version, signedBy: sign)
            } else {
                try await cloud.answerAsk(path: path, body: body, ask: ask.id, tenant: tenant, signedBy: sign)
            }
        } catch {
            askError = Words.NeedsYou.Refused.other(why: "\(error.localizedDescription)")
            // Refused, most often because the ask changed or ended meanwhile: the list is read again, so a row that's gone
            // leaves and one still open stays, with what was said.
            if gen == accountGeneration { await loadAsks() }
            return false
        }
        await loadAsks()
        return true
    }

    /// Declines `ask` (`POST /v1/me/asks/{id}/decline`), signed by this device's key behind a Face ID named `reason`, as
    /// Android's.
    func declineAsk(_ ask: Ask, reason: String) async -> Bool {
        guard mode == .kiff, sessionHasKey, let tenant = kiffTenant else { return false }
        askError = nil
        let gen = accountGeneration
        do {
            _ = try await signer.sign(Data("tafs.ask.decline.v1|\(tenant)|\(ask.id)".utf8), reason: reason, grants: true)
        } catch { return false }
        guard gen == accountGeneration else { return false }
        let signer = self.signer
        do {
            kiff.tenant = tenant
            try await kiff.declineAsk(ask.id, signedBy: { try signer.signConfirmed($0) })
        } catch {
            askError = Words.NeedsYou.Refused.other(why: "\(error.localizedDescription)")
            // Refused, most often because the ask changed or ended meanwhile: the list is read again, so a row that's gone
            // leaves and one still open stays, with what was said.
            if gen == accountGeneration { await loadAsks() }
            return false
        }
        await loadAsks()
        return true
    }

    /// "This wasn't me" on an unpaired computer's ask: its decline with `not_me`, signed by this device's key behind a Face ID
    /// named `reason`, as a decline is. KIFF then signs that computer out, and says whether it did; the outcome is said once
    /// the ask has left the list.
    func declineAskNotMe(_ ask: Ask, reason: String) async -> Bool {
        guard ask.unpaired, mode == .kiff, sessionHasKey, let tenant = kiffTenant else { return false }
        askError = nil
        notMeOutcome = nil
        let gen = accountGeneration
        do {
            _ = try await signer.sign(Data("tafs.ask.decline.v1|\(tenant)|\(ask.id)".utf8), reason: reason, grants: true)
        } catch { return false }
        guard gen == accountGeneration else { return false }
        let signer = self.signer
        do {
            kiff.tenant = tenant
            let signedOut = try await kiff.declineAskNotMe(ask.id, signedBy: { try signer.signConfirmed($0) })
            // Signed out meanwhile: the line is the last account's, and never shown on the next one.
            guard gen == accountGeneration else { return false }
            notMeOutcome = signedOut ? Words.Approval.Unpaired.declined : Words.Approval.Unpaired.declinedStillSignedIn
        } catch {
            guard gen == accountGeneration else { return false }
            askError = Words.NeedsYou.Refused.other(why: "\(error.localizedDescription)")
            if gen == accountGeneration { await loadAsks() }
            return false
        }
        await loadAsks()
        return true
    }

    /// Connect apps as tafs cloud last listed them.
    @Published private(set) var connectApps: TafsCloud.ConnectApps?
    /// The connection started from the list, waiting for its approval sheet.
    @Published var connectStart: TafsCloud.ConnectStart?

    /// Clearing removed tafs' connections is on its way, and how it went, under them in Connect apps.
    @Published private(set) var clearingRemoved = false
    @Published private(set) var clearNote: String?

    /// The search Connect apps last listed, for its next page.
    private(set) var connectAppsQuery = ""
    /// Only the newest search may replace its page, even if an older request ignores cancellation.
    private var connectAppsRequest: UUID?

    /// Reads Connect apps' first page, filtered by what the owner typed.
    func loadConnectApps(_ q: String = "") async {
        guard mode == .kiff else {
            // The reference set's Connect apps over the sample (`-screenshots YES`).
            if mode == .sample, Screenshots.enabled, q.isEmpty {
                connectApps = Screenshots.browser ? SampleScreens.browserConnectApps : SampleScreens.connectApps
                useSampleConnections()
            }
            return
        }
        // The account's connections too, so a connected app lists each one, with its taf and
        // Disconnect.
        if q.isEmpty { await refreshConnections() }
        let gen = accountGeneration
        let request = UUID()
        connectAppsRequest = request
        // Invalidate pagination for the preceding search immediately.
        if connectAppsQuery != q { connectApps = nil }
        connectAppsQuery = q
        do {
            // This phone's signed grants read, as Setup sends it: tafs cloud then says which
            // removed taf's connections Clear may end.
            let signer = self.signer
            planque.tenant = kiffTenant
            let proof = try? await planque.grantsReadProof(signedBy: { try signer.signConfirmed($0) })
            let page = try await cloud.connectApps(q, proof: proof)
            guard gen == accountGeneration, request == connectAppsRequest, !Task.isCancelled else { return }
            connectApps = page
        } catch {
            guard gen == accountGeneration, request == connectAppsRequest, !Task.isCancelled else { return }
            lastError = Words.Connect.appsNotRead(why: "\(error.localizedDescription)")
        }
    }

    /// Adds Connect apps' next page, for the same search; an app listed already isn't again.
    func loadMoreConnectApps() async {
        guard mode == .kiff, let shown = connectApps, let cursor = shown.nextCursor else { return }
        let gen = accountGeneration
        let request = connectAppsRequest
        let q = connectAppsQuery
        do {
            // A fresh signed grants read: planque takes each once, and with it the next page's apps say which
            // tafs need them by their Cards too, and which connections were made under a taf that doesn't.
            let signer = self.signer
            planque.tenant = kiffTenant
            let proof = try? await planque.grantsReadProof(signedBy: { try signer.signConfirmed($0) })
            let page = try await cloud.connectApps(q, provider: shown.provider, cursor: cursor, proof: proof)
            guard gen == accountGeneration, request == connectAppsRequest,
                  q == connectAppsQuery, connectApps?.nextCursor == cursor else { return }
            var merged = page
            merged.apps = TafsCloud.ConnectApps.merged(shown.apps, page.apps)
            merged.byKey = shown.byKey || page.byKey
            // The removed tafs stay as the first page read them, with its proof: a further page only adds apps.
            merged.removedTafs = shown.removedTafs
            merged.removedTafsNote = shown.removedTafsNote
            // The ways and the saved sign-ins are the account's, read with the first page: a further page only adds apps.
            merged.ways = shown.ways
            merged.savedSignIns = shown.savedSignIns
            connectApps = merged
        } catch {
            guard gen == accountGeneration, request == connectAppsRequest else { return }
            lastError = Words.Connect.moreAppsCouldNotListed(why: "\(error.localizedDescription)")
        }
    }

    /// The tafs an app can be connected for: on tafs cloud, and managed by this person.
    var connectableTafs: [Taf] {
        tafs.filter { cloudTaf(for: $0.id) != nil && manages($0.id) }
    }

    /// The tafs one app can be connected for: of those, the ones tafs cloud says need it (`needed_by`), in its
    /// order. A tafs cloud that doesn't say leaves every one, and "Which taf?" asks among them all.
    func connectableTafs(for app: TafsCloud.ConnectApps.App) -> [Taf] {
        Self.connectableTafs(connectableTafs, needed: app.neededBy, cloudID: { self.cloudTaf(for: $0)?.id })
    }

    static func connectableTafs(_ tafs: [Taf], needed: [TafsCloud.ConnectApps.UsedBy]?, cloudID: (UUID) -> String?) -> [Taf] {
        guard let needed else { return tafs }
        return needed.compactMap { n in tafs.first { cloudID($0.id) == n.taf } }
    }

    /// Starts connecting an app for one taf, on `entry` (one of its routes; its row's own route when nil). With `show`, its
    /// approval opens as a sheet over the list; else the start is returned for the screen that asked to show it.
    @discardableResult
    func startConnect(_ app: TafsCloud.ConnectApps.App, entry: String? = nil, for tafID: UUID, login: String? = nil, show: Bool = true) async -> TafsCloud.ConnectStart? {
        guard let c = cloudTaf(for: tafID) else {
            lastError = Words.Connect.tafNotTafsCloudApps
            return nil
        }
        let gen = accountGeneration
        do {
            // A fresh signed grants read, never the list's resent: planque takes each once. With it, tafs cloud
            // decides this taf needs the app by its Card, as the list did.
            let signer = self.signer
            planque.tenant = kiffTenant
            let proof = try? await planque.grantsReadProof(signedBy: { try signer.signConfirmed($0) })
            let start = try await cloud.startConnect(entry ?? app.entry, taf: c.id, login: login, proof: proof)
            guard gen == accountGeneration else { return nil }
            await refreshConnections()
            guard gen == accountGeneration else { return nil }
            if show { connectStart = start }
            return start
        } catch let refused as TafsCloud.CloudError where refused.code == "not_needed" {
            // This taf doesn't use the app: tafs cloud's words, which send the person to Coach. Nothing started.
            guard gen == accountGeneration else { return nil }
            lastError = refused.words ?? refused.message
            return nil
        } catch {
            guard gen == accountGeneration else { return nil }
            lastError = Words.Connect.couldNotConnected(vendor: "\(app.name ?? (app.vendor.isEmpty ? app.title : app.vendor))", why: "\(error.localizedDescription)")
            return nil
        }
    }

    /// Sign in again on a reconnect's row: the sign-in starts from its Connect apps entry, for its taf, as that app's row in
    /// Connect apps starts it, only while that row still says it needs signing in again and starts the grant tafs cloud names
    /// for this taf (`startsReconnect`). Otherwise (no entry, no grant named, an app the list doesn't have or that's
    /// connected or needs setup by now, a row naming another grant, a taf this phone doesn't list)
    /// Connect apps opens instead, where the row offers what it can. Nothing is signed here beyond what Connect apps signs.
    func reconnect(_ r: Reconnect) async {
        let taf = cloudTafs.first { $0.value.id == r.taf.id }.flatMap { holderIDs[$0.key] }
        if let entry = r.entry, let taf, mode == .kiff, let app = await freshConnectApp(entry), Self.startsReconnect(app, grant: r.grant) {
            _ = await startConnect(app, entry: entry, for: taf)
            return
        }
        open("connect-apps")
    }

    /// The Connect apps row for `entry`, from a read made now, never a list kept from earlier: an app signed in again
    /// elsewhere since then must not start a sign-in. The Connect apps screen's own list and search aren't touched. A read
    /// that fails, or a row it doesn't list, is nil, and nothing starts.
    private func freshConnectApp(_ entry: String) async -> TafsCloud.ConnectApps.App? {
        let gen = accountGeneration
        let signer = self.signer
        planque.tenant = kiffTenant
        let proof = try? await planque.grantsReadProof(signedBy: { try signer.signConfirmed($0) })
        guard let page = try? await cloud.connectApps("", proof: proof), gen == accountGeneration else { return nil }
        return page.apps.first { $0.entry == entry }
    }

    /// Whether Sign in again may start this app's sign-in itself: only while its Connect apps row needs signing in again,
    /// never once it's connected (a stale row: signed in again elsewhere) or needs setup, where that row offers no button.
    /// And only for the signed-out `grant` tafs cloud names for this taf, on a row starting that one: with no grant named,
    /// a row naming another, or none, Connect apps opens instead and the person picks the row, as on Android. Sign in again
    /// never starts a guessed connection, and never another taf's on the same app.
    nonisolated static func startsReconnect(_ app: TafsCloud.ConnectApps.App, grant: String?) -> Bool {
        guard let grant, !grant.isEmpty else { return false }
        return app.needsReconnect && !app.connected && !app.needsSetup && app.grant == grant
    }

    // MARK: The Slack door

    /// The taf's Slack bot connections a Slack door can listen through: connected, its own
    /// agent's, marked by planque's catalog entry.
    func slackBots(for tafID: UUID) -> [PlanqueClient.Grant] {
        guard let agent = kiffAgent(for: tafID) else { return [] }
        return grants.filter { $0.slackBot && $0.connected && $0.request.agent == agent }
    }

    /// The channels a Slack bot connection can see, read through planque.
    func slackChannels(_ grantID: String) async -> [PlanqueClient.Channel]? {
        guard planqueReady, sessionHasKey, let tenant = kiffTenant else { return nil }
        let signer = self.signer
        planque.tenant = tenant
        do { return try await planque.channels(grantID: grantID, signedBy: { try signer.signConfirmed($0) }) } catch {
            lastError = Words.Door.slackChannelsCouldNotRead(why: "\(error.localizedDescription)")
            return nil
        }
    }

    /// A Slack door on one channel, in the agreed order: planque subscribes the channel,
    /// approved with Face ID, then tafs cloud makes the door. A door that can't be made takes
    /// the subscription back, so nothing listens without a door.
    func addSlackDoor(_ tafID: UUID, doors: DoorsModel, app: TafsCloud.DoorApp, grant: PlanqueClient.Grant, channel: PlanqueClient.Channel) async -> Bool {
        guard planqueReady, sessionHasKey, let tenant = kiffTenant, let account = grant.account else {
            lastError = Words.Connect.startConnectedToolsFirst(device: "\(ThisDevice.kind)")
            return false
        }
        let where_ = channel.name.isEmpty ? channel.id : "#" + channel.name
        do {
            _ = try await signer.sign(Data("tafs.door.v1|\(tenant)|\(grant.id)|\(channel.id)".utf8),
                                      reason: Words.Door.Slack.letRead(taf: taf(tafID)?.name ?? Words.Door.Slack.theTaf, place: where_), grants: true)
        } catch {
            quietStop = ApprovalReadiness.notApproved(error, kind: Biometry.kind)
            return false
        }
        let signer = self.signer
        planque.tenant = tenant
        planque.signer = { try signer.signConfirmed($0) }
        defer { planque.signer = nil }
        let trigger: String
        do {
            trigger = try await routineInWindow {
                try await planque.subscribe(grantID: grant.id, account: account, slug: PlanqueClient.slackMessageTrigger, channels: [channel.id])
            }
        } catch {
            lastError = Words.Door.slackDidNotSubscribe(`where`: "\(where_)", why: "\(error.localizedDescription)")
            return false
        }
        if await doors.addSlack(app, grant: grant.id, channel: channel.id, trigger: trigger) != nil { return true }
        try? await planque.unsubscribe(grantID: grant.id, trigger: trigger)
        return false
    }

    /// Removes a Slack door in the reverse order: planque's subscription first, signed by
    /// this phone, then the door. One with no subscription named is only the door.
    func removeSlackDoor(_ door: TafsCloud.Door, doors: DoorsModel) async {
        if let grant = door.grant, let trigger = door.trigger {
            guard planqueReady, sessionHasKey, let tenant = kiffTenant else {
                lastError = Words.Door.startConnectedToolsFirstSlack(device: "\(ThisDevice.kind)")
                return
            }
            let signer = self.signer
            planque.tenant = tenant
            planque.signer = { try signer.signConfirmed($0) }
            defer { planque.signer = nil }
            do { try await planque.unsubscribe(grantID: grant, trigger: trigger) } catch {
                lastError = Words.Door.slackSubscriptionNotStoppedDoor(why: "\(error.localizedDescription)")
                return
            }
        }
        await doors.remove(door)
    }

    /// Gives an API-key grant its key, as shown, behind Face ID. A grant with a profile needs
    /// KIFF's words for it shown, as approving does.
    /// tafs cloud's words for a key's sheet (docs/secure-connection.md), read with this phone's
    /// signed grants read, as Connect apps is. Nil when they can't be read: the sheet then
    /// draws the app's own lines.
    func connectionSheet(grant: String) async -> TafsCloud.ConnectionSheet? {
        let signer = self.signer
        planque.tenant = kiffTenant
        let proof = try? await planque.grantsReadProof(signedBy: { try signer.signConfirmed($0) })
        return try? await cloud.connectionSheet(grant: grant, proof: proof)
    }

    func giveKey(grantID: String, shown: String?, key: String) async -> Bool {
        guard planqueReads, sessionHasKey, let tenant = kiffTenant else {
            lastError = Words.Connect.startConnectedToolsFirst(device: "\(ThisDevice.kind)")
            return false
        }
        guard let grant = grants.first(where: { $0.id == grantID }), grant.digestMatches, grant.digest == shown else {
            lastError = PlanqueClient.PlanqueError.digestMismatch.errorDescription
            return false
        }
        let words = shownWords(for: grant)
        if grant.profile != nil, words == nil {
            lastError = PlanqueClient.PlanqueError.wordsUnread.errorDescription
            return false
        }
        guard !key.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return false }
        // A device that lists this connection but never set itself up is set up first (`setUpForWrite`), on this account only.
        let setUpGen = accountGeneration
        guard await setUpForWrite(tenant: tenant), setUpGen == accountGeneration else { return false }
        do {
            _ = try await signer.sign(Data("tafs.connect.v1|\(tenant)|\(grant.id)|\(grant.digest)".utf8),
                                      reason: giveKeyPrompt(grant), grants: true)
        } catch {
            quietStop = ApprovalReadiness.notApproved(error, kind: Biometry.kind)
            return false
        }
        // Another account while this Face ID was up: the key is never given, least of all to the tenant read before it.
        guard setUpGen == accountGeneration else { return false }
        let signer = self.signer
        planque.tenant = tenant
        planque.signer = { try signer.signConfirmed($0) }
        defer { planque.signer = nil }
        do {
            _ = try await routineInWindow { try await planque.giveKey(grant, key: key, words: words) }
        } catch {
            lastError = Words.Connect.keyNotGiven(why: "\(error.localizedDescription)")
            return false
        }
        await refreshConnections()
        return true
    }

    /// Each taf's dial as tafs cloud last sent it (`GET /v1/tafs/{id}/knob`), by its id here.
    @Published private(set) var knobs: [UUID: TafsCloud.Knob] = [:]

    /// Reads the taf's dial from tafs cloud.
    /// The dial reads in flight, by taf: every knob or app-event card in a chat asks for its taf's dial when it appears, and
    /// those asking while one read runs share it (the owner's ask: one call, not one per card). A read that has ended is never
    /// reused, so a card that appears later reads the dial as it is then.
    private var knobReads: [UUID: Task<Void, Never>] = [:]

    func loadKnob(_ tafID: UUID) async {
        if let running = knobReads[tafID] { await running.value; return }
        let read = Task { await readKnob(tafID) }
        knobReads[tafID] = read
        await read.value
        // Only this read's own place: one an account change already cleared, or a newer read in it, is left as it is.
        if knobReads[tafID] == read { knobReads[tafID] = nil }
    }

    private func readKnob(_ tafID: UUID) async {
        guard mode == .kiff, let c = cloudTaf(for: tafID) else { return }
        let gen = accountGeneration, presentation = presentationGeneration
        do {
            var knob = try await cloud.knob(c.id)
            guard gen == accountGeneration, presentation == presentationGeneration else { return }
            if let pending = knob.pending {
                do { knob = try await cloud.knob(c.id, version: pending.version) }
                catch let error as TafsCloud.CloudError where error.status == 404 {
                    // It was installed or replaced while reading: refresh its current state.
                    knob = try await cloud.knob(c.id)
                }
            }
            guard gen == accountGeneration, presentation == presentationGeneration else { return }
            let before = knobs[tafID]
            knobs[tafID] = knob
            noteKnobChanged(tafID, from: before?.draft, to: knob.draft)
            if lastErrorFrom == .knob { lastError = nil }
            // Its change is live now: nothing left to switch to.
            if let made = knobChanges[tafID], let live = knob.version, live >= made.version { knobChanges[tafID] = nil }
        } catch {
            guard gen == accountGeneration, presentation == presentationGeneration else { return }
            fail(Words.Knob.dialCouldNotRead(why: "\(error.localizedDescription)"), from: .knob)
        }
    }

    /// The face was tapped on a stop whose `tap` says it does something: a door opens or
    /// closes through the doors API, and Run now starts a run, each as today, with no new
    /// version. Fixed size choices make a pending version; setup belongs to Coach.
    func pressKnob(_ tafID: UUID, _ item: TafsCloud.Knob.Item) async {
        guard mode == .kiff, manages(tafID), let c = cloudTaf(for: tafID) else { return }
        if item.ok == "approve" {
            _ = await approveKnobEvent(tafID, item: item)
            return
        } else if item.ok == "door", let door = item.door {
            do { _ = try await cloud.setDoorOpen(c.id, door: door, open: !item.on) } catch {
                lastError = item.on ? Words.Door.notClosed(why: error.localizedDescription) : Words.Door.notOpened(why: error.localizedDescription)
            }
        } else if item.ok == "run" {
            _ = await runNow(c)
        } else if item.ok == "remove_follow_up", let followUp = item.followUp {
            do { try await cloud.removeFollowUp(c.id, followUp: followUp) }
            catch { lastError = Words.Knob.followUpNotRemoved(why: "\(error.localizedDescription)") }
        } else {
            return
        }
        await loadKnob(tafID)
    }

    /// A subscription already signed for at planque but not yet acknowledged by tafs cloud.
    /// It is only a retry receipt: the dial's approval state always comes from the server.
    private struct EventSubscriptionReceipt {
        let version: Int
        let approval: TafsCloud.Knob.Item.Approval
        let subscription: String
    }
    private var eventSubscriptionReceipts: [UUID: [String: EventSubscriptionReceipt]] = [:]
    private var eventApprovals: Set<UUID> = []

    @discardableResult
    func approveKnobEvent(_ tafID: UUID, item: TafsCloud.Knob.Item) async -> Bool {
        guard mode == .kiff, manages(tafID), planqueReady, sessionHasKey,
              let tenant = kiffTenant, let taf = cloudTaf(for: tafID),
              let version = knobs[tafID]?.version, item.kind == "app_event", item.ok == "approve",
              let approval = item.approval, approval.state == "needed",
              knobs[tafID]?.wakes.first(where: { $0.id == item.id }) == item else { return false }
        let gen = accountGeneration
        guard eventApprovals.insert(tafID).inserted else { return false }
        defer { if gen == accountGeneration { eventApprovals.remove(tafID) } }
        lastError = nil
        do {
            // Read the live definition before asking the owner. A draft or stale button
            // must not subscribe different filters. The POST checks the version again.
            let live = try await cloud.knob(taf.id)
            guard gen == accountGeneration else { return false }
            guard live.version == version,
                  let current = live.wakes.first(where: { $0.id == item.id }),
                  let currentApproval = current.approval,
                  currentApproval.grant == approval.grant, currentApproval.event == approval.event,
                  currentApproval.config == approval.config else {
                lastError = Words.Knob.eventChangedReadDialAgain
                return false
            }
            if currentApproval.state == "approved" {
                knobs[tafID] = live
                eventSubscriptionReceipts[tafID]?[item.id] = nil
                return true
            }
            guard currentApproval.state == "needed", current.ok == "approve" else { return false }
            let receipt: EventSubscriptionReceipt
            if let kept = eventSubscriptionReceipts[tafID]?[item.id], kept.version == version, kept.approval == approval {
                receipt = kept
            } else {
                await refreshConnections()
                guard gen == accountGeneration else { return false }
                guard let grant = grants.first(where: { $0.id == approval.grant && $0.connected && $0.request.agent == taf.kiffAgent }),
                      let account = grant.account, !account.isEmpty else {
                    lastError = Words.Knob.connectFirst
                    return false
                }
                guard !approvalBlocked else {
                    lastError = approvalReadiness.words(device: ThisDevice.kind, kind: Biometry.name)
                    return false
                }
                let signer = self.signer
                let filters = try JSONEncoder().encode(approval.config)
                let hash = SHA256.hash(data: filters).map { String(format: "%02x", $0) }.joined()
                quietStop = nil
                do {
                    _ = try await signer.sign(Data("tafs.event.v1|\(tenant)|\(taf.id)|\(version)|\(item.id)|\(approval.grant)|\(approval.event)|\(hash)".utf8),
                                              reason: item.words, grants: true)
                } catch {
                    guard gen == accountGeneration else { return false }
                    quietStop = ApprovalReadiness.notApproved(error, kind: Biometry.kind)
                    return false
                }
                guard gen == accountGeneration else { return false }
                planque.tenant = tenant
                // The client's own signer, not a per-call one, so the window holds (planque's routine route).
                planque.signer = { [self] bytes in
                    guard gen == accountGeneration else { throw CancellationError() }
                    return try signer.signConfirmed(bytes)
                }
                defer { planque.signer = nil }
                let subscription = try await routineInWindow {
                    try await planque.subscribe(grantID: approval.grant, account: account, slug: approval.event, config: approval.config)
                }
                guard gen == accountGeneration else { return false }
                receipt = EventSubscriptionReceipt(version: version, approval: approval, subscription: subscription)
                eventSubscriptionReceipts[tafID, default: [:]][item.id] = receipt
            }
            let updated = try await cloud.recordKnobSubscription(taf.id, trigger: item.id,
                subscription: receipt.subscription, version: receipt.version)
            guard gen == accountGeneration else { return false }
            knobs[tafID] = updated
            guard updated.wakes.first(where: { $0.id == item.id })?.approval?.subscription == receipt.subscription,
                  updated.wakes.first(where: { $0.id == item.id })?.approval?.state == "approved" else {
                lastError = Words.Knob.subscriptionMadeDialHasNot
                return false
            }
            eventSubscriptionReceipts[tafID]?[item.id] = nil
            return true
        } catch {
            guard gen == accountGeneration else { return false }
            if error is CancellationError { return false }
            lastError = error.localizedDescription
            return false
        }
    }

    func requestDetail(_ tafID: UUID, run: String) async throws -> TafsCloud.RequestDetail {
        guard mode == .kiff, let taf = cloudTaf(for: tafID) else { throw CancellationError() }
        let generation = accountGeneration
        let detail = try await cloud.request(taf.id, run: run)
        guard generation == accountGeneration else { throw CancellationError() }
        return detail
    }

    /// A fixed size offered by cloud, including all other settings. No app-specific presets.
    func adjustKnob(_ tafID: UUID, item: TafsCloud.Knob.Item, direction: Int) async -> Bool {
        guard manages(tafID), let knob = knobs[tafID],
              knob.acceptsChoices(waitingFor: knobChanges[tafID]?.version),
              let current = TafsCloud.Knob.Ring.allCases.flatMap({ knob.items($0) }).first(where: { $0.id == item.id }),
              current == item, let choice = current.size?.choice(moving: direction) else { return false }
        guard await changeKnob(tafID, { $0 = choice.setting }) else { return false }
        await loadKnob(tafID)
        return true
    }

    /// The dial's last change on each taf, its next version, until the owner switches to it.
    @Published var knobChanges: [UUID: TafsCloud.Knob.Change] = [:]

    /// Changes one thing of the taf's dial: its live `setting` copied, changed, and sent whole
    /// (`PUT …/knob`). tafs cloud makes the next version; nothing runs from it until the
    /// owner switches to it in Versions.
    func changeKnob(_ tafID: UUID, _ change: (inout TafsCloud.Knob.Setting) -> Void) async -> Bool {
        guard mode == .kiff, manages(tafID), let c = cloudTaf(for: tafID), let setting = knobs[tafID]?.setting else { return false }
        var changed = setting
        change(&changed)
        guard changed != setting else { return false }
        let gen = accountGeneration
        do {
            let made = try await cloud.putKnob(c.id, changed)
            guard gen == accountGeneration else { return false }
            knobChanges[tafID] = made
            return true
        } catch {
            guard gen == accountGeneration else { return false }
            lastError = Words.Knob.dialDidNotChange(why: "\(error.localizedDescription)")
            return false
        }
    }

    /// Runs a taf now, outside its schedule. The run's session; nil when it didn't start, when a
    /// Run now for it is on its way, or when its check started no run, which is no failure:
    /// then `runNowWords` holds tafs cloud's words for it, and nothing is said wrong.
    func runNow(_ cloudTaf: TafsCloud.CloudTaf) async -> String? {
        guard runsInFlight.insert(cloudTaf.id).inserted else { return nil }
        defer { runsInFlight.remove(cloudTaf.id) }
        runNowWords[cloudTaf.id] = nil
        let gen = accountGeneration
        do {
            let run = try await cloud.runNow(cloudTaf.id)
            if gen == accountGeneration, let words = run.words { runNowWords[cloudTaf.id] = words }
            return run.session
        } catch let e as TafsCloud.CloudError where Self.waitsForCredits(e) != nil {
            lastError = Self.waitsForCredits(e)
            return nil
        } catch {
            lastError = Words.Taf.runNotStarted(why: "\(error.localizedDescription)")
            return nil
        }
    }

    /// A taf's latest run, as its page shows it.
    struct RunReport: Equatable {
        var session: String?
        var at: Date?
        /// "running" while it works, "idle" once it has stopped.
        var status: String?
        var text: String = ""
        var error: String?
        var finished: Bool { status != nil && status != "running" }
    }

    @Published private(set) var reports: [String: RunReport] = [:]

    /// Loads the taf's latest run and, once it has stopped, its report.
    func loadReport(_ cloudTaf: TafsCloud.CloudTaf) async {
        do {
            let runs = try await cloud.runs(cloudTaf.id)
            guard let latest = runs.first(where: { $0.session != nil }), let session = latest.session else {
                reports[cloudTaf.id] = RunReport(at: runs.first?.at, error: runs.first?.error)
                return
            }
            let r = try await cloud.report(cloudTaf.id, session: session)
            // A run that started and then stopped on an error says why on its row: its report has no text then.
            reports[cloudTaf.id] = RunReport(session: session, at: latest.at, status: r.status, text: r.text, error: latest.error)
        } catch {
            var r = reports[cloudTaf.id] ?? RunReport()
            r.error = Words.Report.runsNotLoaded(why: "\(error.localizedDescription)")
            reports[cloudTaf.id] = r
        }
    }

    /// Removals tafs cloud began and didn't finish (a step failed, or the answer was lost).
    /// Archived tafs aren't listed, so the app finishes these itself on each refresh.
    @Published private(set) var unfinishedRemovals: [TafsCloud.PendingRemoval] = []

    /// The doors tafs cloud offers this account (docs/doors.md): none, and no taf shows Doors.
    @Published private(set) var doorsOffered: [String] = []

    /// The taf here whose tafs cloud id is `cloudID`, when the list has it.
    func tafID(cloud cloudID: String) -> UUID? {
        cloudTafs.first { $0.value.id == cloudID }.flatMap { holderIDs[$0.key] }
    }

    /// The taf behind tafs cloud's id, as the calendar names it, when this person has it listed.
    func tafID(forCloud id: String) -> UUID? {
        holderIDs.first(where: { cloudTafs[$0.key]?.id == id })?.value
    }

    /// Reads the calendar for the selected month's grid (`CalendarMath.range`): one read draws its
    /// day, week and month and the navigator's marks. Another account's read never lands here.
    func loadCalendar(_ state: CalendarState) async {
        let range = CalendarMath.range(state.selected)
        // A screenshot over the sample (`-screen calendar`): no KIFF account to read, so an empty
        // range rather than an error under the header.
        if Screenshots.calendar != nil, mode != .kiff {
            calendarRead = TafsCloud.CalendarRead(from: range.from, to: range.to)
            calendarError = nil
            return
        }
        let gen = accountGeneration
        calendarError = nil
        do {
            let read = try await cloud.calendar(from: range.from, to: range.to)
            guard gen == accountGeneration else { return }
            calendarRead = read
            calendarError = nil
        } catch {
            // A read the calendar cancelled (another range, the view gone) isn't an error.
            guard gen == accountGeneration, !(error is CancellationError), (error as? URLError)?.code != .cancelled else { return }
            calendarError = Words.Home.calendarNotRead(why: "\(error.localizedDescription)")
        }
    }

    /// Whether this person may send in the taf's chat: tafs cloud's one answer on Home (`may_ask`, KIFF's `use`, which a message
    /// there is held to). An `ask_taf` card hands into its chat only then; this app works out no rule of its own, and where Home
    /// doesn't say, nothing is offered.
    func uses(_ tafID: UUID) -> Bool {
        cloudTaf(for: tafID)?.mayAsk == true
    }

    /// The `ask_taf` cards already opened, by id: their words went into the box once, and a second tap only opens the chat.
    private var askTafOpened: Set<String> = []

    /// `ask_taf`'s button: the taf's own chat opens with Coach's handed words in its box, ahead of what's typed there, once for
    /// each card; nothing is sent, and the person sends it.
    func openTafChat(_ tafID: UUID, with words: String, card: String) {
        if askTafOpened.insert(card).inserted { giveBackTafDraft(words, to: tafID) }
        requestedTaf = tafID
    }

    /// The tafs cloud taf behind a taf, when there is one.
    func cloudTaf(for tafID: UUID) -> TafsCloud.CloudTaf? {
        // A trial's chat is its taf's, on tafs cloud (kiff/tafs#173).
        let tafID = trialChats[tafID] ?? tafID
        return holderIDs.first(where: { $0.value == tafID }).flatMap { cloudTafs[$0.key] }
    }

    // MARK: A taf acts (sample mode)

    /// Runs `proposed` through the taf's Card: allowed actions happen, others wait or are refused.
    func propose(_ proposed: ProposedAction, by tafID: UUID) {
        guard let i = tafs.firstIndex(where: { $0.id == tafID }) else { return }
        switch CardCheck.decide(proposed, for: tafs[i]) {
        case .allowed:
            CardCheck.draw(proposed, on: &tafs[i])
            tafs[i].state = .working
            tafs[i].now = proposed.summary
            log(tafID, .done, proposed.summary, amountLine(proposed, Words.Card.withinCard))
        case .held(let reason):
            let now = clock()
            var call = HeldCall(tafID: tafID, proposed: proposed, reason: reason, heldAt: now,
                                expiresAt: now.addingTimeInterval(10 * 60))
            call.nextSteps = tafs[i].card.rules.first { $0.action == proposed.action }?.nextSteps ?? []
            held.insert(call, at: 0)
            tafs[i].state = .waiting
            tafs[i].now = Words.Taf.Now.waitingOn(summary: "\(proposed.summary)")
            log(tafID, .held, Words.Record.held(summary: "\(proposed.summary)"), reason)
            notifyHeld()
        case .refused(let reason):
            tafs[i].now = Words.Taf.Now.refused(summary: proposed.summary)
            log(tafID, .refused, Words.Record.refused(summary: "\(proposed.summary)"), reason)
        }
        save()
    }

    /// Plays the next scripted action of every working taf, so the sample shows the Card at work.
    func playNextDemoActions() {
        guard mode != .kiff else { return }
        for taf in tafs where taf.state == .working {
            guard let script = TafTemplates.template(templateOf[taf.id])?.script, !script.isEmpty else { continue }
            let position = scriptPosition[taf.id, default: 0]
            guard position < script.count else { continue }
            scriptPosition[taf.id] = position + 1
            propose(script[position], by: taf.id)
        }
    }

    // MARK: Allow this from now on

    /// "Allow this from now on", open on `call`: tafs cloud's answer, KIFF's draft as this
    /// phone read it, and whether it's what was offered.
    struct AllowSheet: Identifiable, Equatable {
        let call: HeldCall
        var answer: TafsCloud.AllowAnswer?
        var draft: KIFFClient.AgentDraft?
        var matches = false
        var busy = false
        var error: String?
        /// "Let this one go out too": the held call goes with the same signature.
        var sendHeld = true
        /// The rounded figure was asked for: the sheet no longer offers to round.
        var rounded = false
        var id: UUID { call.id }
    }

    /// "Allow this from now on" on `call`: for someone who manages Cards, on a hold a Card
    /// change can lift, from KIFF, once the service says the feature is live. Decided from
    /// the held call and the account's capabilities, with no request.
    func offersAllow(_ call: HeldCall) -> Bool {
        // A held purchase is answered once, never allowed from now on (Thune).
        mode == .kiff && Self.allowIsLive(kiffAccount?.capabilities) && canManageCards && cloudTaf(for: call.tafID) != nil && HoldAllow.allowable(call)
            && call.purchase == nil && call.purchaseUnreadable != true && call.partlyRead != true
            // A call whose taf isn't named here is refused, nothing else (`answer`).
            && holderName(call.tafID) != nil
    }

    /// Whether "Allow this from now on" is live: the account's capabilities name `holds.allow`.
    /// The service says when, and the app never guesses: a list without it, or no list at all,
    /// shows no button, so nobody taps into a route that isn't there yet.
    nonisolated static func allowIsLive(_ capabilities: [String]?) -> Bool {
        capabilities?.contains("holds.allow") ?? false
    }

    /// Where Allow's sheet was opened: on the chat or the taf's own page, a call let go with it stays there; elsewhere it
    /// goes back to the chat that asked.
    private var allowInChat = false

    /// "Allow this from now on" tapped: the sheet opens, and tafs cloud makes the offer now.
    func openAllow(_ call: HeldCall, inChat: Bool = false) {
        guard HoldAllow.allowable(call) else { return }
        allowInChat = inChat
        allow = AllowSheet(call: call, busy: true)
        Task { await loadAllow(round: false) }
    }

    /// Round up to the figure the offer named: tafs cloud makes the rounded draft, which is
    /// shown and checked the same way. The app never rounds.
    func roundAllow() {
        guard let open = allow, !open.busy else { return }
        allow?.busy = true
        allow?.error = nil
        Task { await loadAllow(round: true) }
    }

    /// tafs cloud's offer for the open sheet's held call, then KIFF's draft, read by this
    /// phone. A late answer for a call whose sheet is no longer open changes nothing, and
    /// rounding up keeps the person's switch.
    @discardableResult
    func loadAllow(round: Bool) async -> Bool {
        guard let open = allow else { return false }
        let call = open.call
        guard let taf = cloudTaf(for: call.tafID)?.id, call.kiffID != nil else {
            allow?.busy = false
            allow?.error = Words.NeedsYou.answerNotTaken
            return false
        }
        let gen = accountGeneration
        do {
            let read = try await HoldAllow.read(cloud: cloud, kiff: kiff, taf: taf, call: call, round: round)
            guard gen == accountGeneration, var now = allow, now.call.id == call.id else { return false }
            now.answer = read.answer
            now.draft = read.draft
            now.matches = read.matches
            now.busy = false
            now.error = nil
            if !round { now.sendHeld = read.answer.offer?.sendHeld ?? true }
            now.rounded = round
            allow = now
            return read.matches
        } catch {
            guard gen == accountGeneration, allow?.call.id == call.id else { return false }
            allow?.busy = false
            allow?.error = Words.Version.cardNotRead(why: "\(error.localizedDescription)")
            return false
        }
    }

    /// One signature: KIFF's draft as this phone read it, confirmed with the approval key,
    /// with the held call when the switch is on, so KIFF lets it go under the same signature.
    /// With it off, the Card changes and the call still waits for its own answer.
    @discardableResult
    func confirmAllow() async -> Bool {
        guard let open = allow, let draft = open.draft, open.matches, !open.busy, !draft.confirmed, let tenant = kiffTenant else { return false }
        guard HoldAllow.allowable(open.call) else { return false }
        // A job signed with it that can't be drawn: nothing signed unread.
        guard !draft.jobUnshown else { return false }
        var hold: (id: String, version: Int)?
        if open.sendHeld {
            // The call goes only as the person saw it: without its version, nothing is signed.
            guard let id = open.call.kiffID, let version = open.call.accountingVersion else {
                allow?.error = Words.NeedsYou.answerNotTaken
                return false
            }
            hold = (id, version)
        }
        let gen = accountGeneration
        allow?.busy = true
        allow?.error = nil
        let signer = self.signer
        do {
            _ = try await signer.sign(Data("tafs.cards.v1|\(tenant)|\(draft.id)|\(draft.version)".utf8), reason: Words.NeedsYou.allowTitle, grants: true)
        } catch {
            if gen == accountGeneration, allow?.call.id == open.call.id {
                allow?.busy = false
                quietStop = ApprovalReadiness.notApproved(error, kind: Biometry.kind)
            }
            return false
        }
        guard gen == accountGeneration else { return false }
        kiff.tenant = tenant
        kiff.setupSigner = { try signer.signConfirmed($0) }
        defer { kiff.setupSigner = nil }
        do {
            if let hold {
                _ = try await kiff.confirmDraft(id: draft.id, version: draft.version, hold: hold.id, accountingVersion: hold.version)
            } else {
                _ = try await kiff.confirmDraft(id: draft.id, version: draft.version)
            }
        } catch {
            if gen == accountGeneration, allow?.call.id == open.call.id {
                allow?.busy = false
                allow?.error = Words.Version.cardNotRead(why: "\(error.localizedDescription)")
            }
            return false
        }
        guard gen == accountGeneration else { return false }
        allow = nil
        // With the call let go too, its run goes on now, as after Approve, and an approval made elsewhere goes back to the
        // chat that asked.
        if let hold, let taf = cloudTaf(for: open.call.tafID) {
            let inChat = allowInChat
            Task {
                guard let went = try? await cloud.continueHeld(taf.id, exception: hold.id) else { return }
                if !inChat, let chat = Self.backTo(went.chat, heldBy: taf.id) { await goBack(to: chat) }
            }
        }
        // The Card changed, and with the switch on the call went: Needs you and the taf read again.
        await refresh()
        return true
    }

    // MARK: The owner answers

    /// Whether the owner can answer `call` from this phone. A held call from KIFF is
    /// answered here only when KIFF checks this phone's signature on it: the session holds
    /// the phone's key, and the hold says which version of it the owner saw.
    func canAnswer(_ call: HeldCall) -> Bool {
        call.kiffID == nil || (kiff.serverVerifiesSignatures && sessionHasKey && kiffTenant != nil && call.accountingVersion != nil)
    }

    /// The answer as KIFF's signed answer message, kiff.answer.v1, names it.
    /// Whether a held purchase changed between the card the owner read and the hold as it is now: its case, version,
    /// digest or any of its words. Approve once is signed only when they're the same.
    nonisolated static func purchaseChanged(drawn: HeldCall, held: HeldCall) -> Bool {
        drawn.purchase == nil || drawn.purchase != held.purchase || drawn.purchaseBinding != held.purchaseBinding
    }

    nonisolated static func kiffAnswer(_ answer: Answer) -> String {
        switch answer {
        case .approveOnce: return "approve-once"
        case .refuse, .nextStep, .change: return "reject"
        case .extraRoom: return "change-card"
        }
    }

    /// Calls KIFF allowed today that the vendor refused, which still count against the
    /// taf's Card totals (kiff/tafs#211, 6.13), newest first.
    /// What of the taf's live Cards' totals is from calls the tool refused, in KIFF's words:
    /// they count until KIFF can confirm nothing moved.
    func pendingLines(_ tafID: UUID) -> [String] {
        (taf(tafID)?.shownCards ?? []).filter(\.countsForReal).flatMap(\.pending)
    }

    /// Whether this person may give a Card extra room (KIFF's cards.manage): Extra room on
    /// a hold is offered only to them. A KIFF that doesn't say leaves it to KIFF to decide.
    var canManageCards: Bool { Self.managesCards(kiffAccount?.capabilities) }

    /// Whether this person manages the taf, as KIFF says for it: its Card, versions, doors,
    /// halting it and removing it. Without KIFF's answer for it (not read yet, or failed),
    /// nothing is shown: an Editor manages only the tafs they made, which the role alone
    /// can't say.
    /// The app shows only what they can do (the 805 retest: a Viewer saw Halt, Versions,
    /// Revoke and the doors' controls, each refused only once tapped).
    func manages(_ tafID: UUID) -> Bool {
        // Browser batch 2's screenshots over the sample show what someone who manages the taf sees.
        // So do the films of Coach's cards and of a try's Install: their yes and Decline are a manager's.
        if mode == .sample, Screenshots.browser || Screenshots.coachCards || Screenshots.trialInstall { return true }
        return Self.manages(kiffAgent(for: tafID).flatMap { access[$0] })
    }

    /// Who issued the taf's Card, as this person may see it: its manager sees who they know
    /// issued it; someone who only uses the taf sees the account, never "You" (the 870 test).
    func issuer(of taf: Taf) -> String {
        mode != .kiff || manages(taf.id) ? taf.card.issuedBy : (accountLabel ?? Words.Card.issuedByAccount)
    }

    nonisolated static func manages(_ access: KIFFClient.Access?) -> Bool {
        access?.manage ?? false
    }

    /// Whether this person may use Coach: as KIFF answers for Setup, an account admin by default.
    var mayUseCoach: Bool { Self.mayUseCoach(setup: access[Self.setupAgent], capabilities: kiffAccount?.capabilities) }

    nonisolated static func mayUseCoach(setup: KIFFClient.Access?, capabilities: [String]?) -> Bool {
        setup?.use ?? (capabilities?.contains("members.manage") ?? false)
    }

    nonisolated static func managesCards(_ capabilities: [String]?) -> Bool {
        capabilities.map { $0.contains("cards.manage") } ?? true
    }

    /// Where a held call from KIFF is answered while the phone cannot answer it.
    func answerPage(for call: HeldCall) -> URL? {
        call.kiffID.map { kiff.answerPage(for: $0) }
    }

    /// `confirmed`: the owner just confirmed this step with Face ID (installing the version
    /// Coach asked for), so the answer is signed without asking again. `installed`: the
    /// version Coach's held call names is live already. `fromNotification`: the answer was
    /// chosen on its notification, so the unlock that opened the app for it counts as its
    /// Face ID or Touch ID (kiff/tafs#236, item 25), for this answer only: it ends here,
    /// signed or not, and the next approval anywhere asks again. `inChat`: answered on the chat's own card, so nothing moves;
    /// an approval made anywhere else goes back to the chat that asked, once tafs cloud names it.
    func answer(_ call: HeldCall, with answer: Answer, confirmed: Bool = false, installed: Bool = false,
                fromNotification: Bool = false, inChat: Bool = false, ask: String? = nil) async {
        if fromNotification { signer.allowUnlockReuse() }
        defer { if fromNotification { signer.endUnlockReuse() } }
        guard held.contains(where: { same($0, call) }) else { return }
        // A sign-in fill is never allowed without its release, which this app can't make yet: no caller (a notification's
        // action, an approval window, anything later) signs an allowing answer for one. Refuse still goes.
        if call.needsRelease == true || held.first(where: { same($0, call) })?.needsRelease == true,
           answer == .approveOnce || answer == .extraRoom {
            lastError = Words.Chrome.releaseUnreadable
            return
        }
        // A call whose taf isn't named here gets no yes of any kind, from any caller, until the name is read.
        if answer != .refuse, holderName(call.tafID) == nil {
            lastError = Words.NeedsYou.heldUnnamed
            return
        }
        // A held purchase (Thune): only Approve once and Refuse, never Extra room, a next step or Allow. Approve only when
        // every word it signs was read, and nothing at all when its case can't be signed as sent.
        let shown = held.first(where: { same($0, call) }) ?? call
        // Read only in part: Refuse only, from any caller (a notification's action, a window, the card).
        if call.partlyRead == true || shown.partlyRead == true, answer != .refuse {
            lastError = Words.NeedsYou.heldUnreadable
            return
        }
        if shown.purchase != nil || shown.purchaseUnreadable == true {
            let allowed: Bool
            switch answer {
            case .refuse: allowed = shown.purchaseBinding != nil
            case .approveOnce: allowed = shown.purchase != nil && shown.purchaseBinding != nil
            default: allowed = false
            }
            guard allowed else {
                lastError = Words.NeedsYou.answerInKiff
                return
            }
            // Approve signs the purchase the card drew, never a newer case read since (other lines, another address):
            // when they differ, nothing is signed and the card is drawn again with what's held now.
            if answer == .approveOnce, AppModel.purchaseChanged(drawn: call, held: shown) {
                lastError = Words.Error.changed
                return
            }
        }
        // Approving Coach's install is installing it (kiff/tafs#206): the switch and its
        // Card come first, then this answer, so tafs never hears of a half-done install.
        if call.install != nil, answer == .approveOnce, !confirmed, !installed {
            lastError = Words.NeedsYou.installFromCard
            return
        }
        // Any other held install, or extra room on one, is never granted from here: only a version going live answers it.
        if call.heldInstall == true, answer == .extraRoom || (answer == .approveOnce && call.install == nil) {
            lastError = Words.NeedsYou.installFromCard
            return
        }
        guard canAnswer(call) else {
            lastError = kiff.serverVerifiesSignatures && !sessionHasKey
                ? Words.NeedsYou.signInAgainToAnswer
                : Words.NeedsYou.answerInKiff
            return
        }
        if call.kiffID == nil, clock() > call.expiresAt {
            resolve(call)
            log(call.tafID, .refused, Words.Record.expired(summary: "\(call.proposed.summary)"), Words.Record.expiredDetail)
            save()
            return
        }
        // Approving, or raising a Card, needs the approval key KIFF holds: without it, only a
        // new sign-in lets this phone approve (kiff/tafs#233).
        if approvalKeyLost, call.kiffID != nil, answer == .approveOnce || answer == .extraRoom {
            lastError = approvalKeyLostWords
            return
        }
        // A purchase's prompt is KIFF's own, naming the shop and the total ("Buy from Papeterie Lumen · €84.20").
        let reason = shown.purchase?.words.prompt
            ?? PromptReason.pick(Words.NeedsYou.Prompt.answer(summary: call.proposed.summary),
                                 mac: Words.NeedsYou.Prompt.answerMac(summary: call.proposed.summary))
        let signature: String
        var signed: KIFFClient.AnswerSignature?
        do {
            if let kiffID = call.kiffID, let tenant = kiffTenant, let version = call.accountingVersion {
                // KIFF's message: this hold, this answer, the hold's version, now.
                let signedAt = ISO8601DateFormatter().string(from: clock())
                var nextStep: String?
                if case .nextStep(let step) = answer { nextStep = step }
                // Change's words are signed by their hash, byte for byte as KIFF checks them.
                var note: String?
                if case .change(let words) = answer { note = words }
                let message = KIFFClient.answerMessage(tenant: tenant, exceptionID: kiffID,
                                                       answer: Self.kiffAnswer(answer),
                                                       nextStep: nextStep, note: note, accountingVersion: version, signedAt: signedAt,
                                                       purchase: shown.purchaseBinding)
                // Approving, or raising a Card, grants authority: the approval key signs it,
                // under the Face ID it checks itself, once KIFF holds it (kiff/tafs#233).
                let grants = sessionHasApprovalKey && (answer == .approveOnce || answer == .extraRoom)
                if grants {
                    signature = confirmed ? try signer.signApprovalConfirmed(message) : try await signer.signApproval(message, reason: reason)
                } else {
                    signature = confirmed ? try signer.signConfirmed(message) : try await signer.sign(message, reason: reason)
                }
                signed = KIFFClient.AnswerSignature(signedAt: signedAt, value: signature)
            } else {
                signature = try await signer.sign(answer: answer, heldID: call.id.uuidString, reason: reason)
            }
        } catch {
            // Closed by the person: cancelled, and the request stays in Needs you.
            if let words = ApprovalReadiness.cancelled(error) {
                lastError = words
                return
            }
            // A prompt closed without a recognized face or finger, while the key is still good.
            lastError = sessionHasApprovalKey && (answer == .approveOnce || answer == .extraRoom)
                ? KIFFClient.notRecognized : Words.Common.notSentUnconfirmed
            return
        }

        if let kiffID = call.kiffID {
            do {
                switch answer {
                case .approveOnce: try await kiff.approveOnce(kiffID, signature: signed, ask: ask)
                case .refuse: try await kiff.reject(kiffID, signature: signed)
                case .nextStep(let step): try await kiff.reject(kiffID, nextStep: step, signature: signed)
                case .extraRoom: try await kiff.changeCard(kiffID, signature: signed)
                case .change(let words): try await kiff.reject(kiffID, note: words, signature: signed)
                }
            } catch KIFFClient.KIFFError.approvalKeyRequired {
                lastError = approvalKeyLostWords
                return
            } catch {
                lastError = Self.answerRefusedWords(error)
                if let code = Self.lastingRefusal(error) { unanswerable[call.id] = code }
                return
            }
        }

        resolve(call)
        if let kiffID = call.kiffID {
            // The paused run goes on with the answer (kiff/tafs#102): the chat shows it working
            // and then its reply, as after a message, and KIFF is read again for the Card's use.
            chatStates[call.tafID, default: ChatState()].awaiting = clock()
            // Asked to go on now, not when KIFF's alert reaches it (kiff/tafs#206). Best
            // effort: the alert and the hold's expiry still continue it.
            let taf = cloudTaf(for: call.tafID)
            Task {
                if let taf {
                    do {
                        let went = try await cloud.continueHeld(taf.id, exception: kiffID)
                        // Approved on Needs you, the lock screen or the watch: back to the chat that asked, at the request.
                        if answer == .approveOnce || answer == .extraRoom, !inChat,
                           let chat = Self.backTo(went.chat, heldBy: taf.id) { await goBack(to: chat) }
                    }
                    catch let refusal as TafsCloud.CloudError where refusal.status == 404 && refusal.code == "run_ended" {
                        // The yes landed after the run that waited on the call had ended: nothing ran, and the owner is told so
                        // (tafs cloud's words), with Retry on the message that run was for, never silence.
                        runEndedAfterApproval(call.tafID, words: refusal.words)
                    } catch {
                        // Best effort, as before: the alert and the hold's expiry still continue it.
                    }
                }
                await refresh()
            }
        }
        // The owner's decision stays in the conversation where the card was, at once and
        // in its history (kiff/tafs#138): "Refused by you · 22:41 · Refund €150.00". For any
        // held call, a taf's or another agent's with a Card; only a taf's line changes too.
        let i = tafs.firstIndex(where: { $0.id == call.tafID })
        let when = clock().shortTime
        switch answer {
        case .approveOnce:
            if call.kiffID == nil, let i { CardCheck.draw(call.proposed, on: &tafs[i]) }
            decide(call, .approved, Words.Record.approvedOnce(at: "\(when)", summary: "\(call.proposed.summary)"),
                   amountLine(call.proposed, Words.Receipt.approvedOnceByLower(owner: "\(ownerName)")), signature: signature)
            if let i { tafs[i].now = call.proposed.summary }
        case .nextStep(let step):
            decide(call, .refused, Words.Record.refusedNextStep(at: "\(when)", summary: "\(call.proposed.summary)"),
                   Words.Record.refusedNextStepDetail(step: "\(step)"), signature: signature)
            if let i { tafs[i].now = step }
        case .extraRoom:
            decide(call, .approved, Words.Record.extraRoom(at: "\(when)", summary: "\(call.proposed.summary)"),
                   Words.Card.cardGotRoomCallNeeded, signature: signature)
            if let i { tafs[i].now = call.proposed.summary }
        case .refuse:
            decide(call, .refused, Words.Record.refusedByYou(at: "\(when)", summary: "\(call.proposed.summary)"), call.reason, signature: signature)
            if let i { tafs[i].now = Words.Taf.Now.refused(summary: call.proposed.summary) }
        case .change(let words):
            // The Record keeps the person's words as they were signed, as what happened: what the taf was told.
            decide(call, .refused, Words.Record.refusedByYou(at: "\(when)", summary: "\(call.proposed.summary)"),
                   Words.Record.refusedWithWords(words: words), signature: signature)
            if let i { tafs[i].now = Words.Taf.Now.refused(summary: call.proposed.summary) }
        }
        if let i, tafs[i].state == .waiting, !held.contains(where: { $0.tafID == call.tafID }) {
            tafs[i].state = .working
        }
        save()
    }

    // MARK: Stopping

    func revoke(_ tafID: UUID) async {
        guard let i = tafs.firstIndex(where: { $0.id == tafID }) else { return }
        if mode == .kiff {
            do {
                for cardID in tafs[i].kiffCardIDs { try await kiff.revoke(cardID: cardID) }
            } catch {
                lastError = Words.Card.revokeFailed(why: "\(error.localizedDescription)")
                return
            }
        }
        guard let j = tafs.firstIndex(where: { $0.id == tafID }) else { return }
        tafs[j].card.revoked = true
        tafs[j].state = .revoked
        tafs[j].now = Words.Taf.Now.cardRevoked
        let dropped = held.filter { $0.tafID == tafID }
        held.removeAll { $0.tafID == tafID }
        let detail = dropped.isEmpty ? Words.Record.Revoked.noNewAction : Words.Record.Revoked.refusedWaiting(count: dropped.count)
        log(tafID, .revoked, Words.Record.Revoked.title(taf: "\(tafs[j].name)"), detail)
        notifyHeld()
        save()
    }

    /// Removes a taf for good, after Face ID: KIFF revokes its Cards first, so it can't act
    /// whatever happens next; then tafs cloud stops it, deletes its runs, chats, memory and
    /// key, and frees its name. Returns what to tell the owner, nil when nothing was done.
    ///
    /// The approval key signs the DELETE itself (`kiff.request.v1` over `DELETE /v1/tafs/{id}`
    /// and its empty body, sent as `KIFF-Device-Signature`), behind Face ID or Touch ID each
    /// time, as a drive's start is: tafs cloud asks KIFF whether this phone signed it.
    func removeTaf(_ tafID: UUID) async -> String? {
        guard mode == .kiff, let taf = taf(tafID), let c = cloudTaf(for: tafID) else { return nil }
        guard let tenant = kiffTenant else { return Words.Error.signInFirstOnDevice(device: "\(ThisDevice.kind)") }
        // The session this removal belongs to: checked after every wait, so nothing of it
        // goes out under another account's sign-in.
        let gen = accountGeneration
        let signedAt = SigningTime.next()
        let message = KIFFClient.requestMessage(tenant: tenant, method: "DELETE", uri: cloud.tafPath(c.id), body: Data(), signedAt: signedAt)
        let signature: String
        do {
            signature = try await signer.signApproval(message, reason: Words.Taf.Remove.prompt(taf: "\(taf.name)"))
        } catch {
            // A closed prompt or a face not recognised says so, never a button that just comes back.
            guard gen == accountGeneration else { return nil }
            return ApprovalReadiness.notDone(error, what: Words.Taf.Remove.button, unconfirmedWords: Words.Taf.Remove.notConfirmed)
        }
        guard gen == accountGeneration else { return nil }

        var cardsLeft = 0
        if !taf.card.revoked {
            for cardID in taf.kiffCardIDs {
                guard gen == accountGeneration else { return nil }
                do { try await kiff.revoke(cardID: cardID) } catch { cardsLeft += 1 }
            }
        }
        guard gen == accountGeneration else { return nil }
        // Its connections go with it, ended by tafs cloud as part of the removal: every status,
        // a waiting or failed one too, and one another taf still uses stays. The phone no longer
        // disconnects them itself, which signed one more request each and missed those.
        let revoked = cardsLeft == 0
            ? Words.Taf.Remove.cardsRevoked
            : Words.Card.kiffDidNotRevokeCards(cardsLeft: "\(cardsLeft)")
        var cards = revoked

        let removal: TafsCloud.Removal
        do { removal = try await cloud.remove(c.id, signature: "t=\(signedAt),v1=\(signature)") } catch {
            guard gen == accountGeneration else { return nil }
            return Words.Taf.Remove.cloudDidNotAnswer(cards: "\(cards)", why: "\(error.localizedDescription)")
        }
        guard gen == accountGeneration else { return nil }
        if cardsLeft == 0, let i = tafs.firstIndex(where: { $0.id == tafID }) {
            tafs[i].card.revoked = true
            tafs[i].state = .revoked
            tafs[i].now = Words.Taf.Now.removed
        }
        // What tafs cloud did with its connections: ended (said once), or not (named among the
        // steps left). The list of connections is read again either way, with no signature.
        cards = Self.removalCards(revoked, removal)
        // Nothing is written to a removed taf again: its box goes.
        setupBoxes[Self.tafBoxKey(tafID)] = nil
        await refreshConnections()
        guard gen == accountGeneration else { return nil }
        guard removal.done else {
            let failed = removal.failed.map(Self.removalStep).joined(separator: ", ")
            return Words.Taf.Remove.notFinishedAfter(cards: "\(cards)", failed: "\(failed)")
        }
        if let agent = holderIDs.first(where: { $0.value == tafID })?.key { cloudTafs[agent] = nil }
        log(tafID, .revoked, Words.Record.Removed.title(taf: "\(taf.name)"), Words.Record.Removed.detail)
        save()
        return Words.Connect.scheduleChatsRunReportsMemory(cards: "\(cards)", taf: "\(taf.name)")
    }

    /// Discards a taf being set up (Home's Discard, for the person whose setup it was): its Cards
    /// are revoked in KIFF first, as before a removal, then tafs cloud is asked, signed as a
    /// removal is (`kiff.request.v1` over `POST` its discard path and the empty body, with the
    /// approval key, behind Face ID). Home is read again: the item is gone. Nil once done;
    /// else what to tell the person.
    func discardSettingUp(_ tafID: UUID) async -> String? {
        guard mode == .kiff, let taf = settingUp.first(where: { $0.id == tafID }), let words = taf.discard,
              let agent = holderIDs.first(where: { $0.value == tafID })?.key, !agent.hasPrefix("setting-up:") else { return nil }
        guard let tenant = kiffTenant else { return Words.Error.signInFirstOnDevice(device: "\(ThisDevice.kind)") }
        let gen = accountGeneration
        let signedAt = SigningTime.next()
        let message = KIFFClient.requestMessage(tenant: tenant, method: "POST", uri: cloud.discardPath(agent), body: Data(), signedAt: signedAt)
        let signature: String
        do {
            signature = try await signer.signApproval(message, reason: words.title.isEmpty ? words.button : words.title)
        } catch {
            guard gen == accountGeneration else { return nil }
            return ApprovalReadiness.notDone(error, what: words.button, unconfirmedWords: Words.Setup.discardNotConfirmed)
        }
        guard gen == accountGeneration else { return nil }
        var cardsLeft = 0
        // Home's Cards, and any a refused Discard named that Home didn't.
        var cardIDs = taf.kiffCardIDs
        for id in discardCardsLeft[agent] ?? [] where !cardIDs.contains(id) { cardIDs.append(id) }
        for cardID in cardIDs {
            guard gen == accountGeneration else { return nil }
            do { try await kiff.revoke(cardID: cardID) } catch { cardsLeft += 1 }
        }
        guard gen == accountGeneration else { return nil }
        do {
            try await cloud.discardSettingUp(agent, signature: "t=\(signedAt),v1=\(signature)")
        } catch let refused as TafsCloud.CloudError where refused.code == "cards_in_force" {
            // KIFF still holds some of its Cards in force, so nothing ended: how many are left.
            // The ones tafs cloud named are kept, so Discard again revokes them too, and Home is
            // read again: it never fails the same way twice.
            guard gen == accountGeneration else { return nil }
            if !refused.cards.isEmpty { discardCardsLeft[agent] = refused.cards }
            await refresh()
            return Words.Card.kiffDidNotRevokeCards(cardsLeft: "\(max(refused.cards.count, cardsLeft, 1))")
        } catch {
            guard gen == accountGeneration else { return nil }
            return (error as? TafsCloud.CloudError).map { $0.words ?? $0.message } ?? error.localizedDescription
        }
        guard gen == accountGeneration else { return nil }
        discardCardsLeft[agent] = nil
        settingUp.removeAll { $0.id == tafID }
        await refresh()
        // tafs cloud took it only once KIFF held none of its Cards in force: none is left to say.
        return nil
    }

    /// What removing this taf takes with it, in tafs cloud's words, for the confirmation before
    /// Face ID: which apps go with it, and which stay for another taf. Reading it ends nothing.
    /// None when tafs cloud has no such words (an older one, an answer that didn't come, the
    /// account changed meanwhile): the confirmation then says only that the taf goes.
    func removalWords(_ tafID: UUID) async -> String? {
        guard mode == .kiff, let c = cloudTaf(for: tafID) else { return nil }
        let gen = accountGeneration
        guard let preview = try? await cloud.removalPreview(c.id), gen == accountGeneration else { return nil }
        return preview.words
    }

    /// The Remove confirmation's message: what always goes, then tafs cloud's words for the
    /// apps that go with it or stay, when it sent some.
    nonisolated static func removeBody(_ body: String, goes words: String?) -> String {
        guard let words, !words.isEmpty else { return body }
        return body + "\n\n" + words
    }

    /// Finishes removals tafs cloud lists as begun. They were confirmed with Face ID when
    /// they began; finishing only deletes what's left of a taf already stopped.
    private func finishRemovals(_ removing: [TafsCloud.PendingRemoval], gen: Int) async {
        var still = removing
        for r in removing {
            guard gen == accountGeneration else { return }
            if let done = try? await cloud.remove(r.id), done.done { still.removeAll { $0.id == r.id } }
        }
        if gen == accountGeneration { unfinishedRemovals = still }
    }

    /// The removal's first words: what became of its Cards, then "Its access to apps is
    /// removed." only when tafs cloud says it ended its connections.
    nonisolated static func removalCards(_ revoked: String, _ removal: TafsCloud.Removal) -> String {
        revoked + (removal.removed.contains("connections") ? Words.Connect.connectionsDisconnected : "")
    }

    nonisolated static func removalStep(_ step: String) -> String {
        switch step {
        case "connections": return Words.Taf.Remove.stepConnections
        case "schedule": return Words.Taf.Remove.stepSchedule
        case "history": return Words.Taf.Remove.stepHistory
        case "memory": return Words.Taf.Remove.stepMemory
        case "key": return Words.Taf.Remove.stepKey
        case "name": return Words.Taf.Remove.stepName
        default: return step
        }
    }

    /// Pauses or resumes a real taf in tafs cloud: no run starts while it is paused.
    /// Pausing doesn't touch its Cards; revoke a Card to stop its authority.
    func setPaused(_ tafID: UUID, _ paused: Bool) async {
        guard mode == .kiff, let c = cloudTaf(for: tafID),
              let agent = holderIDs.first(where: { $0.value == tafID })?.key else { return }
        let gen = accountGeneration
        lastError = nil
        do {
            var updated = try await cloud.setPaused(c.id, paused)
            guard gen == accountGeneration else { return }
            // Home's word on the sidebar stands until Home is read again: the taf's own record doesn't carry it.
            updated.relevantNow = c.relevantNow
            updated.mayAsk = c.mayAsk
            cloudTafs[agent] = updated
            if let i = tafs.firstIndex(where: { $0.id == tafID }), tafs[i].state != .waiting, tafs[i].state != .revoked {
                tafs[i].state = updated.paused ? .paused : .working
                tafs[i].now = updated.paused ? Words.Taf.Now.pausedByYou : updated.nextRun.map { Words.Taf.Now.nextRun(time: "\($0.shortTime)") } ?? Words.Taf.Now.backToWork
            }
        } catch let error as TafsCloud.CloudError where error.status == 502 && paused {
            // Its own schedule is paused, but a start may still come: say so plainly.
            guard gen == accountGeneration else { return }
            lastError = Self.notEveryStartPaused
        } catch let error as TafsCloud.CloudError {
            guard gen == accountGeneration else { return }
            lastError = error.words ?? error.message
        } catch {
            guard gen == accountGeneration else { return }
            lastError = paused ? Words.Taf.Schedule.notPaused(why: error.localizedDescription) : Words.Taf.Schedule.notResumed(why: error.localizedDescription)
        }
    }

    static var notEveryStartPaused: String { Words.Setup.notEveryPaused }

    /// The places tafs cloud delivers its results to itself, set at once (`PUT …/results`).
    @discardableResult
    func setResultPlaces(_ tafID: UUID, _ places: [String]) async -> Bool {
        guard mode == .kiff, manages(tafID), !places.isEmpty, let c = cloudTaf(for: tafID),
              let agent = holderIDs.first(where: { $0.value == tafID })?.key else { return false }
        let gen = accountGeneration
        do {
            var updated = try await cloud.putResults(c.id, places: places)
            guard gen == accountGeneration else { return false }
            updated.relevantNow = c.relevantNow
            updated.mayAsk = c.mayAsk
            cloudTafs[agent] = updated
            await loadKnob(tafID)
            return true
        } catch {
            guard gen == accountGeneration else { return false }
            lastError = Words.Setup.resultsNotChanged(why: "\(error.localizedDescription)")
            return false
        }
    }

    /// A follow-up the taf set itself, removed before it fires.
    func removeFollowUp(_ tafID: UUID, _ followUp: String) async {
        guard mode == .kiff, manages(tafID), let c = cloudTaf(for: tafID) else { return }
        do { try await cloud.removeFollowUp(c.id, followUp: followUp) }
        catch { lastError = Words.Knob.followUpNotRemoved(why: "\(error.localizedDescription)") }
        await loadKnob(tafID)
    }

    func togglePause(_ tafID: UUID) {
        guard mode == .sample, let i = tafs.firstIndex(where: { $0.id == tafID }), tafs[i].state != .revoked else { return }
        tafs[i].state = tafs[i].state == .paused ? .working : .paused
        tafs[i].now = tafs[i].state == .paused ? Words.Taf.Now.pausedByYou : Words.Taf.Now.backToWork
        save()
    }

    // MARK: Halt

    /// Each halt as last read, by the taf's tafs cloud id, "" for the
    /// whole account.
    @Published private(set) var halts: [String: TafsCloud.Halt] = [:]
    @Published private(set) var haltErrors: [String: String] = [:]
    /// Why a halt's latest read failed, by the same id, until one is read.
    @Published private(set) var haltUnread: [String: String] = [:]
    var resumeConfirmationWait: @MainActor () async throws -> Void = { try await Task.sleep(nanoseconds: 10_000_000_000) }

    func haltError(_ tafID: UUID?) -> String? { haltKey(tafID).flatMap { haltErrors[$0] } }
    func haltUnread(_ tafID: UUID?) -> String? { haltKey(tafID).flatMap { haltUnread[$0] } }

    private func tookHalt(_ key: String, _ h: TafsCloud.Halt) {
        halts[key] = h
        haltUnread[key] = nil
    }

    private func recordHaltError(_ key: String, _ words: String) {
        haltErrors[key] = words
        lastError = words
    }

    /// Whether Home offers the account's halt: to someone who manages Cards, while a taf runs,
    /// and whenever the account is halted or halting, tafs or not, since that row is where it
    /// is resumed from. One that couldn't be read may be halted, so its row stays too.
    var showsAccountHalt: Bool {
        guard mode == .kiff, canManageCards else { return false }
        guard cloudTafs.isEmpty else { return true }
        return haltState(nil).map { $0.state != .running } ?? (haltUnread(nil) != nil)
    }

    /// The halt of a taf, or with none of the whole account, as last read; nil until it's read, never "running". What
    /// tafs cloud doesn't run (the sample's tafs, another agent) has no halt there to read, and runs.
    func haltState(_ tafID: UUID?) -> TafsCloud.Halt? {
        guard mode == .kiff, let key = haltKey(tafID) else { return .running }
        return halts[key]
    }

    /// tafs cloud's id for a taf, "" for the account; nil for a taf tafs cloud doesn't run.
    private func haltKey(_ tafID: UUID?) -> String? {
        guard let tafID else { return "" }
        return cloudTaf(for: tafID)?.id
    }

    /// Halts a taf, or with none every taf: one tap, no Face ID, since it only takes authority
    /// away. tafs cloud halts it in kiff/agents and KIFF at once; it reads halted only once
    /// kiff/agents, KIFF's gateway and planque all hold it, and halting until then.
    func halt(_ tafID: UUID?) async {
        guard mode == .kiff, let key = haltKey(tafID) else { return }
        haltErrors[key] = nil
        let gen = accountGeneration
        do {
            let h = try await cloud.halt(key.isEmpty ? nil : key)
            guard gen == accountGeneration else { return }
            tookHalt(key, h)
            // The list reads it halted at once, not at its next read (kiff/tafs#236, item 13).
            await refresh()
        } catch {
            if gen == accountGeneration { recordHaltError(key, tafID == nil ? Words.Taf.Halt.notHaltedAll(why: error.localizedDescription) : Words.Taf.Halt.notHalted(why: error.localizedDescription)) }
        }
    }

    /// Reports a payment the person didn't expect ("Report this payment"): KIFF marks its receipt and its taf is halted, in
    /// kiff/agents, KIFF and planque, as the halt button does; one tap, no Face ID, since it only takes authority away. True
    /// when tafs cloud answered, with the taf's halt read from its answer so the taf shows halting at once.
    func reportPayment(_ entry: RecordEntry) async -> Bool {
        guard mode == .kiff, let trace = entry.reportTraceID else { return false }
        let gen = accountGeneration
        do {
            let answer = try await cloud.reportPayment(traceID: trace)
            guard gen == accountGeneration else { return false }
            if let key = haltKey(entry.tafID) { tookHalt(key, answer.halt) }
            await refresh()
            return true
        } catch {
            return false
        }
    }

    // MARK: Plan & usage (pricing phase 2, docs/accounts.md › Credits and plans)

    /// Reads Plan & usage: the balance and this period's credits from tafs cloud, KIFF's usage
    /// read for the store and the requests, and the period before's credits again once it has
    /// been read. Each read stands alone: one that fails keeps what was read, and says why.
    func refreshUsage() async {
        switch mode {
        case .signedOut:
            usage = nil; offering = nil; offeringError = nil; balance = nil; balanceStale = false; credits = nil; previousCredits = nil; tafCredits = [:]
            creditsError = nil; previousCreditsError = nil; tafCreditsError = [:]; balanceError = nil
        case .sample:
            usage = Self.sampleUsage(); usageError = nil
            balance = Screenshots.plans ? Self.samplePlansBalance : Self.sampleBalance; balanceError = nil
            if Screenshots.plans, offering == nil {
                offering = Screenshots.offering
                purchases.showSample(Screenshots.planProducts)
            }
            credits = Self.sampleCredits(now: clock())
            if previousCredits != nil { previousCredits = Self.sampleCredits(now: clock(), previous: true) }
        case .kiff:
            let gen = accountGeneration
            let againPrevious = previousCredits != nil || previousCreditsError != nil
            async let balanceRead = balanceResult()
            async let creditsRead = creditsResult(previous: false)
            async let previousRead = previousResult(if: againPrevious)
            let usageRead: Result<KIFFClient.Usage, Error>
            do { usageRead = .success(try await kiff.usage()) } catch { usageRead = .failure(error) }
            let (b, c, p) = await (balanceRead, creditsRead, previousRead)
            guard gen == accountGeneration else { return }
            applyBalance(b)
            applyCredits(c)
            if let p { applyPreviousCredits(p) }
            switch usageRead {
            case .success(let read):
                usage = read; usageError = nil
                if let store = read.store { await purchases.load(store.products) }
                await purchases.readSubscription()
                // KIFF's offering, for the App Store account's country: its products read with the rest. A read that
                // fails keeps the cards last read for this account, and says why: never an older page in their place.
                do {
                    let offered = try await kiff.offering(country: await storefrontCountry())
                    guard gen == accountGeneration else { return }
                    offering = offered; offeringError = nil
                    await purchases.load(offered.products)
                } catch {
                    guard gen == accountGeneration else { return }
                    offeringError = Words.Billing.plansCouldNotRead(why: "\(error.localizedDescription)")
                }
            case .failure(let error):
                usageError = Words.Billing.planCouldNotReadKiff(why: "\(error.localizedDescription)")
            }
        }
    }

    /// Reads the period before's credits: when it's first asked for, and again on each refresh
    /// once it has been (never kept for good).
    func readPreviousCredits() async {
        switch mode {
        case .signedOut: previousCredits = nil
        case .sample: previousCredits = Self.sampleCredits(now: clock(), previous: true)
        case .kiff:
            let gen = accountGeneration
            let read = await creditsResult(previous: true)
            guard gen == accountGeneration else { return }
            applyPreviousCredits(read)
        }
    }

    private func applyPreviousCredits(_ read: Result<TafsCloud.Credits?, Error>) {
        switch read {
        case .success(let c): previousCredits = c; previousCreditsError = nil
        case .failure(let e): previousCreditsError = Self.creditsWords(e)
        }
    }

    /// The period before's read, only when `read`: once it has been read, never kept for good.
    private func previousResult(if read: Bool) async -> Result<TafsCloud.Credits?, Error>? {
        guard read else { return nil }
        return await creditsResult(previous: true)
    }

    /// A credits read, kept with its failure: nil for a tafs cloud without it (404).
    private func creditsResult(previous: Bool) async -> Result<TafsCloud.Credits?, Error> {
        do { return .success(try await cloud.credits(previous: previous)) } catch { return .failure(error) }
    }

    /// This period's read: a tafs cloud without it shows no panel; a failure keeps what was
    /// read, and says why in tafs cloud's words.
    private func applyCredits(_ read: Result<TafsCloud.Credits?, Error>) {
        switch read {
        case .success(let c): credits = c; creditsError = nil
        case .failure(let e): creditsError = Self.creditsWords(e)
        }
    }

    /// Why credits couldn't be read: tafs cloud's words when it gives them.
    static func creditsWords(_ e: Error, what: String = Words.Usage.credits) -> String {
        (e as? TafsCloud.CloudError)?.words ?? Words.Common.couldNotReadWhy(what: "\(what)", why: "\(e.localizedDescription)")
    }

    /// Reads one taf's credits and its newest runs in a period; with `more`, the next page,
    /// added after the runs already read.
    func readTafCredits(_ taf: String, previous: Bool = false, more: Bool = false) async {
        guard mode == .kiff else { return }
        let key = CreditsKey(taf: taf, previous: previous)
        let after = more ? tafCredits[key]?.next : nil
        if more, after == nil { return }
        let gen = accountGeneration
        let read: TafsCloud.TafCredits
        do {
            guard let got = try await cloud.credits(taf: taf, previous: previous, after: after) else {
                guard gen == accountGeneration else { return }
                tafCreditsError[key] = nil
                return
            }
            read = got
        } catch {
            guard gen == accountGeneration else { return }
            tafCreditsError[key] = Self.creditsWords(error, what: more ? Words.Usage.moreRuns : Words.Work.itsRuns)
            return
        }
        guard gen == accountGeneration else { return }
        tafCreditsError[key] = nil
        if more, var known = tafCredits[key] {
            let seen = Set(known.items.map(\.run))
            known.items += read.items.filter { !seen.contains($0.run) }
            known.next = read.next
            tafCredits[key] = known
        } else {
            tafCredits[key] = read
        }
    }

    /// The sample's credits: its tafs' words, as tafs cloud writes them.
    static func sampleCredits(now: Date, previous: Bool = false) -> TafsCloud.Credits {
        if previous {
            return TafsCloud.Credits(period: nil, credits: 2310, runs: 126, words: Words.Sample.Credits.lastPeriod,
                                     tafs: [.init(taf: "sample-support", credits: 1480, runs: 74, words: Words.Sample.Credits.refundsLast),
                                            .init(taf: "sample-parcels", credits: 830, runs: 52, words: Words.Sample.Credits.invoicesLast)],
                                     note: Self.sampleCreditsNote)
        }
        return TafsCloud.Credits(period: nil, credits: 1240, runs: 69, words: Words.Sample.Credits.thisPeriod,
                                 tafs: [.init(taf: "sample-support", credits: 820, runs: 41, words: Words.Sample.Credits.refundsThis),
                                        .init(taf: "sample-parcels", credits: 420, runs: 28, words: Words.Sample.Credits.invoicesThis)],
                                 notCounted: .init(runs: 9, words: Words.Sample.Credits.notCounted,
                                                   lines: [.init(why: "coach", runs: 6, words: Words.Sample.Credits.notCountedCoach),
                                                           .init(why: "trial", runs: 2, words: Words.Sample.Credits.notCountedTrials),
                                                           .init(why: "failed", runs: 1, words: Words.Sample.Credits.notCountedFailed)]),
                                 note: Self.sampleCreditsNote)
    }

    static var sampleCreditsNote: String { Words.Sample.Credits.note }

    /// The sample's balance, as tafs cloud words it, the same as Android's: Solo, about half the
    /// period's credits left.
    static let sampleBalance = TafsCloud.Balance(
        balance: .init(state: "ok", meterPct: 48, words: Words.Sample.Credits.balanceWords,
                       detail: Words.Sample.Credits.balanceDetail),
        planLine: Words.Sample.Credits.planLine, planTone: "ok", homeLine: nil)

    /// The sample's balance with no plan yet and plans to choose (`Screenshots.plans`): Solo may be bought.
    /// On a plan (`-samplePlansOn`), KIFF offers its changes (`tiers`) but not a first plan (`solo`).
    static var samplePlansBalance: TafsCloud.Balance {
        TafsCloud.Balance(
            balance: .init(state: "ok", meterPct: nil, words: Words.Sample.Credits.balanceWords,
                           buy: .init(solo: Screenshots.plansOn == nil, tiers: true)),
            planLine: Words.Sample.Credits.planLine, planTone: "ok", homeLine: nil)
    }

    /// A balance read, kept with its failure: nil for a tafs cloud without it (404).
    private func balanceResult() async -> Result<TafsCloud.Balance?, Error> {
        do { return .success(try await cloud.balance()) } catch { return .failure(error) }
    }

    /// A read that works is the balance now, and a raise's stale state is over. One that fails
    /// keeps what was read, and says why in tafs cloud's words.
    private func applyBalance(_ read: Result<TafsCloud.Balance?, Error>) {
        switch read {
        case .success(let b): balance = b; balanceError = nil; balanceStale = false
        case .failure(let e): balanceError = Self.creditsWords(e, what: Words.Usage.theBalance)
        }
    }

    /// The balance alone, for Settings' Plan card and Home's line, with each refresh: quietly,
    /// a failure keeps what was read.
    private func refreshPlan(gen: Int) async {
        let read = await balanceResult()
        guard gen == accountGeneration else { return }
        applyBalance(read)
    }

    /// The balance read again, signing nothing: after a raise whose read failed.
    func readBalance() async {
        guard mode == .kiff else { return }
        let gen = accountGeneration
        let read = await balanceResult()
        guard gen == accountGeneration else { return }
        applyBalance(read)
    }

    /// The codes a chat, Coach or Run now is refused with while the tafs wait for credits.
    static let creditsCodes: Set<String> = ["credits_used_up", "limit_reached", "no_plan"]

    /// tafs cloud's words for a refusal for want of a plan (`no_plan`), which the chat keeps as a prompt with
    /// Choose a plan and Not now (kiff/tafs#2190, as Android's #2193); nil for every other refusal, which keeps
    /// the plain line.
    static func planNeeded(_ e: TafsCloud.CloudError) -> String? {
        e.code == "no_plan" ? waitsForCredits(e) : nil
    }

    /// The plan prompt over a taf's chat: its words only while they're still that chat's line, so another error
    /// never wears it.
    func planPrompt(_ tafID: UUID) -> String? {
        guard let words = chatPlanNeeded[tafID], chatErrors[tafID] == words else { return nil }
        return words
    }

    /// Coach's plan prompt, the same way.
    var setupPlanPrompt: String? {
        guard let words = setupPlanNeeded, setupError == words else { return nil }
        return words
    }

    /// Not now: the prompt and its line go; the words stay in the box.
    func dismissPlanPrompt(_ tafID: UUID) {
        if chatErrors[tafID] == chatPlanNeeded[tafID] { chatErrors[tafID] = nil }
        chatPlanNeeded[tafID] = nil
    }

    func dismissSetupPlanPrompt() {
        if setupError == setupPlanNeeded { setupError = nil }
        setupPlanNeeded = nil
    }

    /// tafs cloud's words for a refusal because the tafs wait for credits (409 with a credits
    /// code); nil for any other error.
    static func waitsForCredits(_ e: TafsCloud.CloudError) -> String? {
        guard e.status == 409, let code = e.code, creditsCodes.contains(code) else { return nil }
        return e.words ?? e.message
    }

    // MARK: Buying, raising the limit, and asking an admin

    /// Buys Solo through the App Store, for this account.
    /// Buys one of KIFF's offering plans on the App Store, by the product KIFF names for it, only where KIFF says it can be
    /// bought here (`buy`). True once the App Store took it, and `purchaseConfirm` says what it confirms
    /// (`confirmation(of:outcome:read:)`): "You're on …" only once KIFF's offering, read again after the purchase, marks that
    /// very plan as the account's (`current`), never on the App Store's "purchased" alone; anything else keeps the page with
    /// its message.
    @discardableResult
    func subscribe(_ tapped: Offering.Item) async -> Bool {
        // The item as the offering held now lists it, by id: never one it no longer lists, or a copy that differs.
        guard let shown = offering, let item = shown.items.first(where: { $0.id == tapped.id }), item.kind == .plan else { return false }
        // What this Apple Account holds for this account: the current plan's product when StoreKit's entitlements have it
        // with this account's token, else nothing (none, another account's, or unread).
        var owns: String?
        if shown.replaces(item), let held = shown.plans.first(where: \.current)?.product,
           let token = usage?.store?.appAccountToken, await purchases.holds(held, accountToken: token) {
            owns = held
        }
        // `Offering.tap`, the rule vectors/offering-buy.json pins: a first purchase, a replacement from the current plan's
        // product (StoreKit replaces within the subscription group), or nothing.
        let product: String
        switch shown.tap(item, owns: owns) {
        case .purchase(let p), .replace(_, let p): product = p
        case .nothing(let why):
            if why == "store_account" { planMessage = Words.Billing.appStoreCouldNotConfirm }
            return false
        }
        let outcome = await buy(product, request: nil)
        guard let confirm = Self.confirmation(of: item, outcome: outcome, read: offering) else { return false }
        // A plan the App Store took: Choose a plan shows the confirmation in its place, never a note on the list.
        planMessage = nil
        confirmReads = 0
        purchaseConfirm = confirm
        return true
    }

    /// What a plan's purchase confirms, by how it ended and KIFF's offering read after it (`refreshUsage`), as Android's:
    /// bought, and KIFF marks that plan `current` → frame 2; bought, not yet marked → frame 3, read again until it is;
    /// bought, and KIFF marks it `scheduled` (the App Store moves the account to it at the renewal) → KIFF's own line for
    /// it, kept and not read again; waiting on Apple (Ask to Buy) → its own line, the same way. Anything else (cancelled,
    /// failed, not recorded, not added) is nil: Choose a plan stays, with its message.
    static func confirmation(of item: Offering.Item, outcome: PurchaseOutcome?, read: Offering?) -> PurchaseConfirm? {
        guard item.kind == .plan else { return nil }
        switch outcome {
        case .pending:
            return PurchaseConfirm(item: item.id, waiting: true, words: Words.Billing.pendingCredits)
        case .done:
            let now = read?.items.first { $0.id == item.id }
            if now?.current == true { return PurchaseConfirm(item: item.id, waiting: false) }
            if now?.scheduled == true, let line = now?.scheduledLine ?? now?.changeNote, !line.isEmpty {
                return PurchaseConfirm(item: item.id, waiting: true, words: line)
            }
            return PurchaseConfirm(item: item.id, waiting: true)
        default:
            return nil
        }
    }

    /// While the confirmation waits on KIFF (frame 3): reads only KIFF's offering, after each of `confirmWaits` in turn,
    /// since its `current` is all the wait looks at; once KIFF marks the bought plan current, or when the reads run out,
    /// Plan & usage is read once in full. Then frame 2 if KIFF has the plan, or, the reads run out, that it hasn't, with
    /// Try again. Run by the confirmation's own task, so it stops when it goes; a sign-out or another account stops it, and
    /// a confirmation held in its own words is never read again.
    func awaitPurchaseConfirmed() async {
        let gen = accountGeneration
        guard let item = purchaseConfirm?.item else { return }
        while confirmReads < confirmWaits.count {
            guard let shown = purchaseConfirm, shown.reads else { return }
            if confirmWaits[confirmReads] > 0 { try? await Task.sleep(nanoseconds: confirmWaits[confirmReads]) }
            if Task.isCancelled { return }
            confirmReads += 1
            // A read that failed counts as one and says nothing: the plans keep what their own reads left.
            let offered = try? await kiff.offering(country: await storefrontCountry())
            guard gen == accountGeneration, purchaseConfirm?.item == shown.item else { return }
            if let offered { offering = offered; offeringError = nil }
            // Each read asks what it confirms again: KIFF can mark the plan `scheduled` (a move at the renewal) a few seconds
            // after the purchase, and then its own line stands, never "not added".
            if let settled = settledConfirm(item), settled.words != nil {
                purchaseConfirm = settled
                return
            }
            if planCurrent(item) || confirmReads == confirmWaits.count {
                await refreshUsage()
                break
            }
        }
        guard gen == accountGeneration, let shown = purchaseConfirm, shown.item == item, shown.reads else { return }
        if let settled = settledConfirm(item), !settled.reads {
            purchaseConfirm = settled
        } else {
            purchaseConfirm = PurchaseConfirm(item: item, waiting: true, notAdded: true)
        }
    }

    /// What a bought plan confirms by KIFF's offering as last read (`confirmation(of:outcome:read:)`, bought): frame 2 once
    /// it's `current`, KIFF's own line once it's `scheduled`, else still waiting; nil when the offering no longer lists it.
    private func settledConfirm(_ item: String) -> PurchaseConfirm? {
        guard let plan = offering?.items.first(where: { $0.id == item }) else { return nil }
        return Self.confirmation(of: plan, outcome: .done, read: offering)
    }

    /// Try again, once the reads ran out: they start over, and frame 2 follows if KIFF has added the plan by then.
    func checkPurchaseAgain() {
        guard let shown = purchaseConfirm, shown.notAdded else { return }
        confirmReads = 0
        purchaseConfirm = PurchaseConfirm(item: shown.item, waiting: true)
    }

    /// Done: the confirmation closes, with Choose a plan under it; it opens nothing else.
    func dismissPurchaseConfirm() {
        purchaseConfirm = nil
        confirmReads = 0
    }

    /// Whether KIFF's offering, as last read, marks this plan as the account's.
    private func planCurrent(_ item: String) -> Bool { offering?.items.contains { $0.id == item && $0.current } == true }

    /// Buys a pack of credits through the App Store; with a member's request, it answers it.
    func buyPack(_ pack: KIFFClient.Usage.Store.Pack, answering request: KIFFClient.PackRequest? = nil) async {
        await buy(pack.appleProduct, request: request)
    }

    @discardableResult
    private func buy(_ product: String, request: KIFFClient.PackRequest?) async -> PurchaseOutcome? {
        planMessage = nil
        guard mode == .kiff, let token = usage?.store?.appAccountToken else {
            planMessage = Words.Billing.onlySomeoneWhoManagesAccount
            return nil
        }
        let outcome = await purchases.buy(product, accountToken: token, requestID: request?.id)
        switch outcome {
        case .done: planMessage = nil
        case .cancelled, .nothingToRestore: break
        case .pending: planMessage = Words.Billing.pendingCredits
        case .notRecorded: planMessage = Words.Billing.boughtNotRecorded
        case .notAdded(let why), .needsSupport(let why): planMessage = why
        case .failed(let why): planMessage = Words.Billing.notBought(why: "\(why)")
        }
        await refreshUsage()
        return outcome
    }

    /// The packs Plan & usage lists (docs/accounts.md): the First month pack first, only while
    /// tafs cloud says it can be bought, then the packs that can be bought again.
    var offeredPacks: [KIFFClient.Usage.Store.Pack] {
        usage?.store?.offered(firstMonth: balance?.balance.buy?.firstMonthReady == true) ?? []
    }

    /// Whether Plan & usage shows the Credits panel: tafs cloud's word, and yes where it
    /// doesn't say or the balance isn't read.
    var showsCreditsPanel: Bool { balance?.balance.creditsPanel != false }

    /// Brings back this Apple account's purchases, and sends each to KIFF. One that finds
    /// nothing says so.
    func restorePurchases() async {
        planMessage = nil
        guard mode == .kiff else { return }
        switch await purchases.restore() {
        case .done: planMessage = Words.Billing.restored
        case .nothingToRestore: planMessage = Words.Billing.nothingToRestore
        case .notRecorded: planMessage = Words.Billing.restoredNotRecorded
        case .notAdded(let why), .needsSupport(let why): planMessage = why
        case .failed(let why): planMessage = Words.Billing.notRestored(why: "\(why)")
        default: break
        }
        await refreshUsage()
    }

    /// Asks the account's admins, with a reason: for a raise of the spend limit, or for a pack.
    func askAdmin(raise: Bool, pack: KIFFClient.Usage.Store.Pack? = nil, reason: String) async -> Bool {
        planMessage = nil
        guard mode == .kiff else { return false }
        do {
            _ = try await kiff.askAdmin(raise: raise, pack: raise ? nil : pack?.id,
                                        reason: reason.trimmingCharacters(in: .whitespacesAndNewlines))
            await refreshUsage()
            return true
        } catch {
            planMessage = Words.Billing.Request.notSent(why: "\(error.localizedDescription)")
            return false
        }
    }

    /// Takes back this person's request.
    func withdrawRequest(_ request: KIFFClient.PackRequest) async {
        planMessage = nil
        guard mode == .kiff else { return }
        do {
            _ = try await kiff.withdrawRequest(request.id)
        } catch {
            planMessage = Words.Billing.Request.notWithdrawn(why: "\(error.localizedDescription)")
        }
        await refreshUsage()
    }

    /// Raises the spend limit one step (Company), behind Face ID: the act of someone who
    /// manages billing, which KIFF takes only signed by this phone, and a replayed signature is
    /// refused, so one tap is one step. Then the balance is read again, so the screen says what
    /// it is now. Nil once raised; else why not, empty when the prompt was closed.
    func raiseLimit() async -> String? {
        guard mode == .kiff, let tenant = kiffTenant else { return Words.Usage.RaiseLimit.signInFirst }
        guard sessionHasKey else { return Words.SignIn.againToSignDevice(device: "\(ThisDevice.kind)") }
        // The last raise went through, and the balance it changed hasn't been read since:
        // another tap would raise it again for a balance the screen no longer shows.
        guard !balanceStale else { return Self.readBalanceFirst }
        // Only with the limit now drawn: the signature covers `from_cents`, never signed unseen.
        guard let raise = balance?.balance.raise, raise.drawn, let from = raise.fromCents else { return Self.noRaise }
        // One raise at a time, from the tap: a fast second tap asks for no second Face ID.
        guard !raising else { return "" }
        raising = true
        defer { raising = false }
        let gen = accountGeneration
        do { _ = try await signer.sign(Data("tafs.raise-limit.v1|\(tenant)|\(from)".utf8), reason: Words.Usage.RaiseLimit.prompt) } catch { return "" }
        guard gen == accountGeneration else { return "" }
        let signer = self.signer
        kiff.tenant = tenant
        kiff.setupSigner = { try signer.signConfirmed($0) }
        defer { kiff.setupSigner = nil }
        do {
            try await kiff.raiseLimit(from: from)
        } catch let e as KIFFClient.KIFFError where Self.kiffCode(e) == "limit_changed" {
            // Someone raised it meanwhile, or this screen was stale: read the balance again, which
            // offers the raise from the limit it is now.
            guard gen == accountGeneration else { return "" }
            await readBalance()
            return Self.limitChanged
        } catch let e as KIFFClient.KIFFError where Self.kiffCode(e) == "limit_ceiling" {
            guard gen == accountGeneration else { return "" }
            return Self.limitCeiling
        } catch {
            guard gen == accountGeneration else { return "" }
            return Words.Usage.RaiseLimit.notRaised(why: "\(error.localizedDescription)")
        }
        // A switch while the PUT was out: its answer is the old account's, and changes nothing here.
        guard gen == accountGeneration else { return "" }
        // It went through. Until the balance is read again, the screen says so and offers only a read.
        balanceStale = true
        await readBalance()
        await refreshUsage()
        return nil
    }

    static var readBalanceFirst: String { Words.Card.limitRaisedReadBalanceAgain }
    static var noRaise: String { Words.Card.limitCanNotRaisedRight }
    static var limitChanged: String { Words.Usage.limitChanged }
    static var limitCeiling: String { Words.Usage.limitCeiling }

    /// KIFF's code for a 409 refusal of a raise (`limit_changed`, `limit_ceiling`), as its
    /// `reason` or its `error`.
    static func kiffCode(_ e: KIFFClient.KIFFError) -> String? {
        guard case .server(409, let message, let reason) = e else { return nil }
        return reason ?? message
    }

    /// A member's request for a raise, answered by raising the limit: why not, if it wasn't.
    func answerRaise() async {
        planMessage = nil
        if let why = await raiseLimit(), !why.isEmpty { planMessage = why }
    }

    /// Declines a member's request, with a note: the admin's answer, behind Face ID.
    func declineRequest(_ request: KIFFClient.PackRequest, note: String) async -> Bool {
        planMessage = nil
        guard mode == .kiff, let tenant = kiffTenant else { return false }
        guard sessionHasKey else {
            planMessage = Words.SignIn.againToSign
            return false
        }
        let gen = accountGeneration
        do { _ = try await signer.sign(Data("tafs.decline-request.v1|\(tenant)|\(request.id)".utf8), reason: Words.Billing.Request.declinePrompt) } catch { return false }
        guard gen == accountGeneration else { return false }
        let signer = self.signer
        kiff.tenant = tenant
        kiff.setupSigner = { try signer.signConfirmed($0) }
        defer { kiff.setupSigner = nil }
        do {
            _ = try await kiff.declineRequest(request.id, note: note.trimmingCharacters(in: .whitespacesAndNewlines))
        } catch {
            guard gen == accountGeneration else { return false }
            planMessage = Words.Billing.Request.notDeclined(why: "\(error.localizedDescription)")
            await refreshUsage()
            return false
        }
        await refreshUsage()
        return true
    }

    /// The KIFF agent a taf acts as: what KIFF's usage counts it by.
    func kiffAgent(for tafID: UUID) -> String? {
        holderIDs.first(where: { $0.value == tafID })?.key
    }

    /// The Record entry of a call, by KIFF's call key.
    func recordEntry(forCall key: String) -> RecordEntry? {
        record.first { $0.entityID == key }
    }

    /// The sample's KIFF read: no store, nothing billed, no requests; the purchase screens'
    /// screenshots get the store, as an admin sees it.
    static func sampleUsage() -> KIFFClient.Usage {
        KIFFClient.Usage(store: Screenshots.purchases || Screenshots.plans ? Screenshots.store : nil)
    }

    func refreshHalt(_ tafID: UUID?) async {
        guard mode == .kiff, let key = haltKey(tafID) else { return }
        let gen = accountGeneration
        do {
            let h = try await cloud.halted(key.isEmpty ? nil : key)
            guard gen == accountGeneration else { return }
            tookHalt(key, h)
        } catch is CancellationError {
            // Dropped by the app itself (its screen went away): the next one reads it.
        } catch let error as URLError where error.code == .cancelled {
        } catch {
            if gen == accountGeneration { haltUnread[key] = error.localizedDescription }
        }
    }

    /// Resumes a halted taf, or with none every taf, behind Face ID: KIFF first, signed by
    /// this phone, since it gives authority back; then tafs cloud, which lets kiff/agents run
    /// it only once KIFF says it is resumed. What it was doing before the halt doesn't come back.
    @discardableResult
    func resumeHalt(_ tafID: UUID?) async -> Bool {
        guard mode == .kiff, let key = haltKey(tafID) else { return false }
        haltErrors[key] = nil
        guard sessionHasKey, let tenant = kiffTenant else {
            recordHaltError(key, Words.SignIn.againToSign)
            return false
        }
        let agent: String?
        if let tafID {
            guard let a = cloudTaf(for: tafID)?.kiffAgent, !a.isEmpty else { return false }
            agent = a
        } else {
            agent = nil
        }
        let name = tafID.flatMap { taf($0)?.name }
        let gen = accountGeneration
        do {
            try await ResumeConfirmation.confirm(signer: signer, message: Data("tafs.resume.v1|\(tenant)|\(agent ?? "*")".utf8),
                reason: name.map { Words.Taf.Halt.resumePrompt(taf: "\($0)") } ?? Words.Taf.Halt.resumeAllPrompt, wait: resumeConfirmationWait)
        } catch ResumeConfirmation.Failure.timedOut {
            if gen == accountGeneration { recordHaltError(key, Words.Approval.biometryTimedOut(biometry: Biometry.name)) }
            return false
        } catch {
            if gen == accountGeneration { recordHaltError(key, ApprovalReadiness.cancelled(error) ?? Words.Taf.Halt.notResumedUnconfirmed) }
            return false
        }
        guard gen == accountGeneration else { return false }
        let signer = self.signer
        kiff.tenant = tenant
        kiff.setupSigner = { try signer.signConfirmed($0) }
        defer { kiff.setupSigner = nil }
        do {
            try await kiff.resume(agent: agent)
        } catch {
            if gen == accountGeneration { recordHaltError(key, name.map { Words.Taf.Halt.kiffNotResumed(taf: $0, why: error.localizedDescription) } ?? Words.Taf.Halt.kiffNotResumedAll(why: error.localizedDescription)) }
            return false
        }
        guard gen == accountGeneration else { return false }
        do {
            let h = try await cloud.releaseHalt(key.isEmpty ? nil : key)
            guard gen == accountGeneration else { return false }
            tookHalt(key, h)
            await refresh()
            return true
        } catch {
            if gen == accountGeneration { recordHaltError(key, name.map { Words.Taf.Halt.cloudNotResumed(taf: $0, why: error.localizedDescription) } ?? Words.Taf.Halt.cloudNotResumedAll(why: error.localizedDescription)) }
            return false
        }
    }

    // MARK: Deleting the account

    /// Why deleting the account stopped, for its sheet; nil when nothing went wrong.
    @Published var deleteAccountError: String?

    /// Deletes the account everywhere, behind Face ID (kiff/tafs#185, App Store Review
    /// Guideline 5.1.1(v)): tafs cloud erases every taf and what it and kiff/agents keep; then
    /// planque forgets the account's connections; then KIFF, last, since it ends this phone's
    /// session. Then the app signs out. Every step can be asked again, so when one fails the
    /// owner tries again and it goes on from there. True once the account is deleted.
    @discardableResult
    func deleteAccount() async -> Bool {
        deleteAccountError = nil
        guard mode == .kiff else { return false }
        guard sessionHasKey, let tenant = kiffTenant else {
            deleteAccountError = Words.SignIn.againToSign
            return false
        }
        let gen = accountGeneration
        do {
            _ = try await signer.sign(Data("tafs.delete-account.v1|\(tenant)".utf8), reason: Words.Settings.DeleteAccount.prompt)
        } catch { return false }
        guard gen == accountGeneration else { return false }
        do {
            let r = try await cloud.deleteAccount()
            guard r.done else {
                deleteAccountError = Words.Settings.DeleteAccount.notErasedYet
                return false
            }
        } catch let error as TafsCloud.CloudError where error.status == 403 {
            deleteAccountError = Words.Settings.DeleteAccount.ownerOnly
            return false
        } catch {
            deleteAccountError = Words.Settings.DeleteAccount.notErased(why: "\(error.localizedDescription)")
            return false
        }
        // A sign-in that changed during a step stops it there: nothing of another account is erased (as Android's and
        // Windows' `current()` after every step).
        guard gen == accountGeneration else { return false }
        let signer = self.signer
        await loadDeviceID()
        planque.tenant = tenant
        planque.signer = { try signer.signConfirmed($0) }
        kiff.tenant = tenant
        kiff.setupSigner = { try signer.signConfirmed($0) }
        defer { kiff.setupSigner = nil; planque.signer = nil }
        do {
            try await routineInWindow { try await planque.eraseAccount() }
        } catch {
            deleteAccountError = Words.Settings.DeleteAccount.connectionsLeft(why: "\(error.localizedDescription)")
            return false
        }
        guard gen == accountGeneration else { return false }
        do {
            try await kiff.deleteAccount()
        } catch {
            deleteAccountError = Words.Settings.DeleteAccount.kiffNotDeleted(why: "\(error.localizedDescription)")
            return false
        }
        // KIFF deleted the account, and its sessions with it.
        forgetSession()
        return true
    }

    // MARK: Memory

    /// What each taf remembers between its runs and chats, newest first.
    @Published private(set) var memories: [UUID: [TafsCloud.Note]] = [:]
    @Published var memoryErrors: [UUID: String] = [:]

    /// Reloads what a taf remembers. On KIFF it comes from tafs cloud; in sample mode it
    /// lives here.
    func loadMemory(_ tafID: UUID) async {
        if mode == .sample {
            if memories[tafID] == nil, let taf = taf(tafID) { memories[tafID] = Self.sampleNotes(taf, at: clock()) }
            return
        }
        guard let c = cloudTaf(for: tafID) else { return }
        let gen = accountGeneration
        let result: Result<[TafsCloud.Note], Error>
        do { result = .success(try await cloud.memory(c.id)) } catch { result = .failure(error) }
        guard gen == accountGeneration, mode == .kiff else { return }
        switch result {
        case .success(let notes): memories[tafID] = notes; memoryErrors[tafID] = nil
        case .failure(let error): memoryErrors[tafID] = Words.Taf.Memory.notLoaded(why: "\(error.localizedDescription)")
        }
    }

    /// Forgets one note. It goes from the list at once, and comes back if tafs cloud refuses.
    /// Only that note comes back: another Forget may have finished meanwhile, and its
    /// note must stay gone.
    @discardableResult
    func forget(_ note: TafsCloud.Note, from tafID: UUID) async -> Bool {
        guard let before = memories[tafID], before.contains(note) else { return false }
        memories[tafID] = before.filter { $0.id != note.id }
        memoryErrors[tafID] = nil
        if mode == .sample { return true }
        guard let c = cloudTaf(for: tafID) else { putBack(note, in: tafID); return false }
        let gen = accountGeneration
        do {
            try await cloud.forget(c.id, note: note.id)
            return gen == accountGeneration
        } catch let e as TafsCloud.CloudError where e.status == 404 {
            return gen == accountGeneration // already gone
        } catch {
            guard gen == accountGeneration else { return false }
            putBack(note, in: tafID)
            memoryErrors[tafID] = Words.Taf.Memory.notForgotten(why: "\(error.localizedDescription)")
            return false
        }
    }

    /// Puts one note back in the list as it is now, newest first.
    private func putBack(_ note: TafsCloud.Note, in tafID: UUID) {
        var notes = memories[tafID] ?? []
        guard !notes.contains(where: { $0.id == note.id }) else { return }
        notes.append(note)
        notes.sort { $0.updatedAt > $1.updatedAt }
        memories[tafID] = notes
    }

    /// A sample taf's notes: the kind of thing a real one writes down as it learns.
    private static func sampleNotes(_ taf: Taf, at now: Date) -> [TafsCloud.Note] {
        let notes: [(String, String, TimeInterval)] = [
            ("/how-you-like-it.md", Words.Sample.Memory.explain, 3_600),
            ("/customers/regulars.md", Words.Sample.Memory.regulars, 86_400),
            ("/from-the-owner.md", Words.Sample.Memory.askFirst, 3 * 86_400),
        ]
        return notes.enumerated().map { i, n in
            TafsCloud.Note(id: "sample-\(taf.id.uuidString)-\(i)", path: n.0, content: n.1, updatedAt: now.addingTimeInterval(-n.2))
        }
    }

    // MARK: Versions (kiff/tafs#107)

    /// Each taf's versions, oldest first, as tafs cloud keeps them: like app builds, any one
    /// can be live.
    @Published private(set) var versions: [UUID: [TafsCloud.Version]] = [:]
    @Published var versionErrors: [UUID: String] = [:]

    /// The version being made live on a taf, while this phone works on it.
    @Published private(set) var switchingVersion: [UUID: Int] = [:]
    /// A switch under way on each taf, as tafs cloud keeps it: one that didn't finish shows
    /// here, to finish or cancel. Nothing of the taf runs meanwhile.
    @Published private(set) var switches: [UUID: TafsCloud.Switching] = [:]

    /// Where a trial's version's check moves as its Install makes it live (tafs cloud's `check_moved` at Try), with the
    /// version it's for: shown in the install dialog and carried back with the install.
    struct TrialCheck: Equatable { let n: Int; let moved: TafsCloud.CheckMoved }
    @Published private(set) var trialChecks: [UUID: TrialCheck] = [:]

    /// A version live whose check couldn't be moved after its switch (`check_not_moved`): tafs cloud's words, with the
    /// Move the check button Versions shows, which sends the same read back.
    struct NotMovedCheck: Equatable { let n: Int; let notMoved: TafsCloud.CheckNotMoved }
    @Published private(set) var checksNotMoved: [UUID: NotMovedCheck] = [:]

    /// A switch as tafs cloud answers it, keeping the `check_moved` an earlier answer named for the same version: the
    /// versions read and a switch asked again don't repeat it, and tafs cloud compares what's carried back before it moves
    /// anything, so a kept one that went stale is refused there, never applied.
    static func keepingCheck(_ sw: TafsCloud.Switching, from old: TafsCloud.Switching?) -> TafsCloud.Switching {
        var sw = sw
        if sw.checkMoved == nil, let old, old.n == sw.n { sw.checkMoved = old.checkMoved }
        return sw
    }

    /// Move the check (`check_not_moved`'s button): the same read sent back to the live version, which runs only the move.
    @discardableResult
    func moveCheck(_ tafID: UUID) async -> Bool {
        guard mode == .kiff, let c = cloudTaf(for: tafID), let pending = checksNotMoved[tafID] else { return false }
        let gen = accountGeneration
        versionErrors[tafID] = nil
        do {
            let answer = try await cloud.retryCheckMove(c.id, version: pending.n, pending.notMoved)
            guard gen == accountGeneration else { return false }
            checksNotMoved[tafID] = answer.notMoved.map { NotMovedCheck(n: pending.n, notMoved: $0) }
        } catch let error as TafsCloud.CloudError {
            guard gen == accountGeneration else { return false }
            // check_changed or check_not_live (409): what it would read changed, or its version isn't live any more. The
            // offer goes, and the versions are read again, so the page shows which version is live now. The words are said
            // after that read, which clears what was said before.
            if error.status == 409 {
                checksNotMoved[tafID] = nil
                await loadVersions(tafID)
                guard gen == accountGeneration else { return false }
            }
            versionErrors[tafID] = error.words ?? Words.Version.notLive(n: "\(pending.n)", why: "\(error.message)")
            return false
        } catch {
            guard gen == accountGeneration else { return false }
            versionErrors[tafID] = Words.Version.notLive(n: "\(pending.n)", why: "\(error.localizedDescription)")
            return false
        }
        await loadVersions(tafID)
        return checksNotMoved[tafID] == nil
    }

    /// Decline on a change's card: tafs cloud ends version `n` and any older one waiting with it, then the versions and the dial are
    /// read again, so the card says it was declined and offers no yes. tafs cloud's own words when it refuses (a version in use,
    /// one that waits for nothing, a draft approved meanwhile). False when it didn't go through, why in `lastError`.
    @discardableResult
    func declineVersion(_ n: Int, of tafID: UUID) async -> Bool {
        guard mode == .kiff, manages(tafID), let c = cloudTaf(for: tafID) else { return false }
        let gen = accountGeneration
        let said: TafsCloud.VersionDeclined
        do {
            said = try await cloud.declineVersion(c.id, version: n)
        } catch let refusal as TafsCloud.CloudError {
            guard gen == accountGeneration else { return false }
            lastError = refusal.words ?? Words.Common.notSentUnconfirmed
            return false
        } catch {
            guard gen == accountGeneration else { return false }
            lastError = Words.Common.notSentUnconfirmed
            return false
        }
        guard gen == accountGeneration else { return false }
        // What tafs cloud answered is said at once, so the card says it was declined though the read after it fails.
        versions[tafID] = versions[tafID]?.map { v in
            guard said.declined.contains(v.n) else { return v }
            var ended = v
            ended.declined = true
            ended.declinedWords = said.words ?? ended.declinedWords
            return ended
        }
        await loadVersions(tafID)
        await loadKnob(tafID)
        return true
    }

    /// tafs cloud's word for version `n` of `tafID` once its person said no to it, or nil while it hasn't (`declined`).
    func declinedWords(_ n: Int, of tafID: UUID) -> String? {
        guard let v = versions[tafID]?.first(where: { $0.n == n }), v.declined == true else { return nil }
        return v.declinedWords ?? Words.Coach.Approval.decline
    }

    /// Reloads a taf's versions from tafs cloud.
    func loadVersions(_ tafID: UUID) async {
        guard mode == .kiff, let c = cloudTaf(for: tafID) else { return }
        let gen = accountGeneration
        let result: Result<TafsCloud.VersionState, Error>
        do { result = .success(try await cloud.versionState(c.id)) } catch { result = .failure(error) }
        guard gen == accountGeneration, mode == .kiff else { return }
        switch result {
        case .success(let state):
            versions[tafID] = state.versions
            let before = switches[tafID]
            switches[tafID] = state.switching.map { Self.keepingCheck($0, from: before) }
            versionErrors[tafID] = nil
            // Move the check is for the live version only: once another version is live, or a switch is under way, the
            // offer goes, so a button left on screen can't send its version's `…/live` (tafs cloud also refuses it,
            // 409 check_not_live). A list that names no live version says nothing, and the offer stays.
            if let pending = checksNotMoved[tafID],
               state.switching != nil || state.versions.contains(where: { $0.live && $0.n != pending.n }) {
                checksNotMoved[tafID] = nil
            }
        case .failure(let error): versionErrors[tafID] = Words.Version.notLoaded(why: "\(error.localizedDescription)")
        }
    }

    /// Makes a version live, forward or back, with one Face ID. When the version brings a
    /// Card revision, the switch begins first, so nothing of the taf runs from then until
    /// it ends; then that Face ID signs the draft's confirmation, which KIFF verifies, as
    /// connecting does; then the version goes live. A switch that stops half way stays
    /// begun (the taf doesn't run), and tafs cloud ends it once KIFF has the Card, or this
    /// phone finishes or cancels it. Otherwise it only asks for Face ID:
    /// nobody checks that signature, so it is the owner's presence, never a record. Such a
    /// switch changes no authority; KIFF decides every call under the live Cards.
    /// The Card a version brings, as the owner reads it before Face ID (kiff/tafs#107):
    /// its draft, each revised Card with its terms now. Nil with `versionErrors` when it
    /// can't be read.
    func versionCard(_ version: TafsCloud.Version, of tafID: UUID) async -> KIFFClient.AgentDraft? {
        if mode == .sample, Screenshots.versionSheet { return version.draft.flatMap { sampleVersionDrafts[$0] } }
        guard mode == .kiff, let tenant = kiffTenant, let id = switchDraft(version, of: tafID) else { return nil }
        let gen = accountGeneration
        kiff.tenant = tenant
        do {
            let draft = try await kiff.draft(id: id)
            return gen == accountGeneration ? draft : nil
        } catch {
            guard gen == accountGeneration else { return nil }
            versionErrors[tafID] = Words.Version.cardNotRead(why: "\(error.localizedDescription)")
            return nil
        }
    }

    /// The Card draft a switch to `version` waits for: the one tafs cloud prepared when it
    /// began (kiff/tafs#122), else the version's own.
    func switchDraft(_ version: TafsCloud.Version, of tafID: UUID) -> String? {
        if let sw = switches[tafID], sw.n == version.n { return sw.draft }
        return version.draft
    }

    /// Versions whose Card KIFF refused at confirm because a Card moved on since it was
    /// drafted: the owner drafts it again, and reads it before any Face ID.
    @Published private(set) var staleVersionCards: [UUID: Int] = [:]

    /// Begins the switch to a version (kiff/tafs#122): tafs cloud prepares the Card draft it
    /// waits for, which the owner then reads, and from here nothing of the taf runs. With
    /// `redraft`, its Cards are drafted again. Nil with `versionErrors` when it can't begin.
    func prepareSwitch(_ version: TafsCloud.Version, of tafID: UUID, redraft: Bool = false, stopBlocking: Bool = false) async -> TafsCloud.Switching? {
        guard mode == .kiff, let c = cloudTaf(for: tafID), !version.live else { return nil }
        // A view-only session changes nothing: no switch is begun from it, and it says why (as `useVersion`).
        guard !approvalViewOnly else {
            versionErrors[tafID] = approvalKeyLostWords
            return nil
        }
        let gen = accountGeneration
        versionErrors[tafID] = nil
        blockedInstalls[tafID] = nil
        do {
            let begun = try await cloud.beginSwitch(c.id, version: version.n, redraft: redraft, stopBlocking: stopBlocking)
            let sw = Self.keepingCheck(begun, from: switches[tafID])
            guard gen == accountGeneration else { return nil }
            switches[tafID] = sw
            switchStopped(tafID, sw)
            staleVersionCards[tafID] = nil
            return sw
        } catch let error as TafsCloud.CloudError where error.status == 409 && !error.blocking.isEmpty {
            guard gen == accountGeneration else { return nil }
            // Named, in tafs cloud's words, with the one step that clears it (kiff/tafs#206).
            blockedInstalls[tafID] = version.n
            versionErrors[tafID] = error.words ?? Words.Version.cantGoLive(n: "\(version.n)", why: "\(error.message)")
            return nil
        } catch {
            guard gen == accountGeneration else { return nil }
            versionErrors[tafID] = Words.Version.cantGoLive(n: "\(version.n)", why: "\(error.localizedDescription)")
            return nil
        }
    }

    /// The version whose install a run is in the way of, by taf: the panel offers "Stop it
    /// and install" (kiff/tafs#206).
    @Published private(set) var blockedInstalls: [UUID: Int] = [:]

    /// A version's Card that changed between the screen and the tap (kiff/tafs#115): put
    /// on screen to read again; nothing was signed.
    @Published private(set) var changedVersionCards: [UUID: KIFFClient.AgentDraft] = [:]

    /// `shownDraft` is the version of the draft the owner's screen showed: Face ID signs
    /// exactly that, and a version that brings a Card with nothing shown signs nothing.
    /// The taf and version Coach's held install names (kiff/tafs#206), with its switch begun
    /// (what's in the way stopped first) and the Card draft it waits for: the owner reads that
    /// Card before the one Face ID. Nil, with `versionErrors` or `lastError`, when it can't begin.
    func beginCoachInstall(_ call: HeldCall) async -> CoachInstall? {
        guard let ask = call.install else { return nil }
        let match = cloudTafs.first { $0.value.id == ask.taf } ?? cloudTafs.first { $0.value.name.caseInsensitiveCompare(ask.taf) == .orderedSame }
        guard let agent = match?.key, let tafID = holderIDs[agent] else {
            lastError = Words.Version.coachUnknownTaf
            return nil
        }
        await loadVersions(tafID)
        guard let version = versions[tafID]?.first(where: { $0.n == ask.n }) else {
            lastError = Words.Version.noSuch(taf: match?.value.name ?? Words.Version.thatTaf, n: "\(ask.n)")
            return nil
        }
        if version.live {
            // Live already: approving only tells Coach so.
            await answer(call, with: .approveOnce, installed: true)
            return nil
        }
        guard let sw = await prepareSwitch(version, of: tafID, stopBlocking: true) else { return nil }
        return CoachInstall(call: call, tafID: tafID, version: version, hasCard: sw.draft != nil)
    }

    /// Coach's held install, ready for the owner (kiff/tafs#206).
    struct CoachInstall: Identifiable {
        let call: HeldCall
        let tafID: UUID
        let version: TafsCloud.Version
        /// The version brings a Card change, read before the Face ID.
        let hasCard: Bool
        var id: UUID { call.id }
    }

    /// `approving`: the held version_install of Coach's this install answers (kiff/tafs#206):
    /// approved once the version is live, signed with the same Face ID.
    @discardableResult
    func useVersion(_ version: TafsCloud.Version, of tafID: UUID, shownDraft: String? = nil, approving: HeldCall? = nil) async -> Bool {
        guard mode == .kiff, let tenant = kiffTenant, let c = cloudTaf(for: tafID), let taf = taf(tafID) else { return false }
        guard !version.live, switchingVersion[tafID] == nil else { return false }
        // A view-only session changes nothing (KIFF's `approval_mode: view`): no version is installed from it, on a tap
        // or signed, and no switch is begun. It says why, in the words this phone already uses for view-only.
        guard !approvalViewOnly else {
            versionErrors[tafID] = approvalKeyLostWords
            return false
        }
        switchingVersion[tafID] = version.n
        defer { switchingVersion[tafID] = nil }
        versionErrors[tafID] = nil
        let gen = accountGeneration
        let signer = self.signer
        kiff.tenant = tenant
        defer { kiff.setupSigner = nil }

        var draft: KIFFClient.AgentDraft?
        // The POST that makes it live as the approval key signed it, for a version with no Card that isn't a tap, or a tap
        // tafs cloud then wanted signed.
        var signedLive: TafsCloud.SignedLive?
        // Installed on a plain tap, unsigned (`change.installsOnTap`).
        var tapped = false
        // The one app event this install carries under its Face ID (docs/doors.md, "An app event at install"), if any.
        var carriedEvent: CarriedEvent?
        changedVersionCards[tafID] = nil
        // Begun before any Card changes, with the draft tafs cloud prepared: from here
        // nothing of the taf runs. Again for a switch under way is the same switch.
        let sw: TafsCloud.Switching
        do { sw = try await cloud.beginSwitch(c.id, version: version.n, stopBlocking: approving != nil) } catch {
            guard gen == accountGeneration else { return false }
            versionErrors[tafID] = Words.Version.cantGoLive(n: "\(version.n)", why: "\(error.localizedDescription)")
            return false
        }
        guard gen == accountGeneration else { return false }
        let kept = Self.keepingCheck(sw, from: switches[tafID])
        let moved = kept.checkMoved
        /// The approval key signs the POST that makes it live, behind Face ID or Touch ID. False when the owner backed
        /// out: the switch it began is dropped, and the taf runs again as it was.
        ///
        /// `carrying`: the one app event the install subscribes, signed with it under the same Face ID. The install
        /// (`kiff.request.v1`) and planque's subscribe (`planque.request.v1`) are built here with one `signed_at`, and the
        /// approval key signs both hashes once (`kiff.requests.v1`), as a Chrome's pairing is. tafs cloud checks the pair
        /// before anything is made and forwards the subscription as signed; planque's read proof, under the same step, lets
        /// it check the connection is this taf's own.
        func signLive(carrying carried: CarriedEvent? = nil) async -> Bool {
            do {
                if let carried {
                    let subscribe = try PlanqueClient.subscribeEventBody(account: carried.account, slug: carried.event, config: carried.config)
                    let request = try cloud.liveRequest(c.id, version: version.n, check: moved,
                                                        event: .init(trigger: carried.trigger, grant: carried.grant, subscribe: subscribe))
                    planque.tenant = tenant
                    let signedAt = SigningTime.next()
                    let installHash = RequestsTogether.hash(KIFFClient.requestMessage(tenant: tenant, method: "POST", uri: request.path,
                                                                                      body: request.body, signedAt: signedAt))
                    let subscribeHash = RequestsTogether.hash(try planque.subscribeEventMessage(grantID: carried.grant, body: subscribe,
                                                                                                signedAt: signedAt))
                    let signature = try await signer.signApproval(RequestsTogether.message(tenant: tenant, signedAt: signedAt, installHash, subscribeHash),
                                                                  reason: Words.Version.Prompt.use(n: "\(version.n)", taf: "\(taf.name)"))
                    guard gen == accountGeneration else { return false }
                    let together = try await planque.togetherHeader(signedAt: signedAt, signature: signature, with: installHash)
                    let proof = try await planque.grantsReadProof { try signer.signConfirmed($0) }
                    signedLive = TafsCloud.SignedLive(path: request.path, body: request.body,
                                                      signature: RequestsTogether.header(signedAt: signedAt, signature: signature, with: subscribeHash),
                                                      headers: ["Planque-Subscribe-Signature": together, "Planque-Device-Signature": proof])
                    return true
                }
                let request = try cloud.liveRequest(c.id, version: version.n, check: moved)
                let signature = try await signDoorRequest(method: "POST", path: request.path, body: request.body,
                                                          reason: Words.Version.Prompt.use(n: "\(version.n)", taf: "\(taf.name)"))
                signedLive = TafsCloud.SignedLive(path: request.path, body: request.body, signature: signature)
                return true
            } catch {
                guard gen == accountGeneration else { return false }
                await cancelSwitch(tafID)
                return false
            }
        }
        switches[tafID] = kept
        switchStopped(tafID, sw)
        if let id = sw.draft {
            // Nothing shown, nothing signed.
            guard shownDraft != nil else { return false }
            guard sessionHasKey else {
                versionErrors[tafID] = Words.Connect.startConnectedToolsFirst(device: "\(ThisDevice.kind)")
                return false
            }
            do { draft = try await kiff.draft(id: id) } catch {
                guard gen == accountGeneration else { return false }
                versionErrors[tafID] = Words.Version.cardNotRead(why: "\(error.localizedDescription)")
                return false
            }
        }
        guard gen == accountGeneration else { return false }
        // The Card changed since it was shown: the new one goes on screen, the switch is
        // dropped, and the owner reads it again before any Face ID.
        if let draft, draft.version != shownDraft, !draft.confirmed, draft.status != "claimed" {
            changedVersionCards[tafID] = draft
            await cancelSwitch(tafID)
            versionErrors[tafID] = Words.Version.outOfDateCard
            return false
        }
        // Whether this install itself just took a Face ID for its Card (a draft already confirmed or claimed takes none).
        var cardSigned = false
        // A claimed draft is later than confirmed, its Cards issued all the same.
        if let draft, !draft.confirmed, draft.status != "claimed", draft.jobUnshown {
            // A job signed with it that can't be drawn (`DraftJobLine` says so on the version): nothing signed unread.
            guard gen == accountGeneration else { return false }
            await cancelSwitch(tafID)
            return false
        }
        if let draft, !draft.confirmed, draft.status != "claimed" {
            do {
                _ = try await signer.sign(Data("tafs.cards.v1|\(tenant)|\(draft.id)|\(draft.version)".utf8),
                                          reason: Words.Version.Prompt.useWithCard(n: "\(version.n)", taf: "\(taf.name)"), grants: true)
                cardSigned = true
            } catch {
                // The owner backed out before the Card changed: the taf runs again as it was.
                guard gen == accountGeneration else { return false }
                await cancelSwitch(tafID)
                return false
            }
            guard gen == accountGeneration else { return false }
            kiff.setupSigner = { try signer.signConfirmed($0) }
            do {
                _ = try await kiff.confirmDraft(id: draft.id, version: draft.version)
            } catch {
                guard gen == accountGeneration else { return false }
                if case KIFFClient.KIFFError.server(409, _, "card_revised") = error {
                    // A Card moved on since it was drafted (KIFF's reason):
                    // drafted again, it's read again.
                    staleVersionCards[tafID] = version.n
                    versionErrors[tafID] = Words.Version.cardOutOfDate(n: "\(version.n)")
                } else {
                    versionErrors[tafID] = Words.Version.installUnconfirmed(n: "\(version.n)", why: "\(error.localizedDescription)")
                }
                return false
            }
            await keepKIFFAlerts(tenant: tenant, gen: gen)
            // Coach's tools are never given inside another confirmation: still to give, their
            // own step is asked (docs/coach.md › Coach's tools step).
            if gen == accountGeneration, coachTools?.toGive == true { coachToolsAsked = true }
        } else if let change = sw.change, change.installsOnTap {
            // tafs cloud says a plain tap installs it (docs/api.md, the switch's `change`): it widens nothing, and the
            // Cards in force hold every write. What it changes is shown first, with Install and Cancel, and no Face ID.
            // tafs cloud works it out again at `…/live`: when it then wants the install signed (403 `signature_required`,
            // the change moved since it was read), Face ID signs it below and it's sent once more, signed.
            guard await askTapInstall(n: version.n, change: change, note: version.note) else {
                guard gen == accountGeneration else { return false }
                await cancelSwitch(tafID)
                return false
            }
            tapped = true
        } else {
            // No Card to confirm and not a tap: the approval key signs the POST that makes it live, behind Face ID or
            // Touch ID, and tafs cloud asks KIFF whether this phone signed it, as for a removal. The one app event the
            // version brings, still waiting for its yes, goes with it under the same Face ID, so its card asks nothing
            // more; none, or more than one, and it goes as before.
            carriedEvent = await eventToCarry(tafID, version: version.n)
            guard gen == accountGeneration else { return false }
            guard await signLive(carrying: carriedEvent) else { return false }
        }
        guard gen == accountGeneration else { return false }
        var live: TafsCloud.LiveAnswer?
        do {
            // The read its check moves to, as this switch named it and the Card sheet showed it: carried back, or none.
            live = try await cloud.makeLive(c.id, version: version.n, check: moved, signed: signedLive)
        } catch let e as TafsCloud.CloudError where tapped && signedLive == nil && e.status == 403 && e.code == "signature_required" {
            // A tap install tafs cloud wants signed after all: Face ID, then the signed POST once. Never sent unsigned again.
            guard gen == accountGeneration, await signLive(), gen == accountGeneration else { return false }
            do { live = try await cloud.makeLive(c.id, version: version.n, check: moved, signed: signedLive) } catch {
                guard gen == accountGeneration else { return false }
                versionErrors[tafID] = Words.Version.notLive(n: "\(version.n)", why: "\(error.localizedDescription)")
                return false
            }
        } catch let e as TafsCloud.CloudError where carriedEvent != nil && Self.carriedPairRefused(e) {
            // tafs cloud refuses the whole install when the pair doesn't hold (`event_…`, `one_pair_per_install`): nothing
            // was made, so the install is asked once more on its own, and the event waits on its own card, as before.
            guard gen == accountGeneration, await signLive(), gen == accountGeneration else { return false }
            do { live = try await cloud.makeLive(c.id, version: version.n, check: moved, signed: signedLive) } catch {
                guard gen == accountGeneration else { return false }
                versionErrors[tafID] = Words.Version.notLive(n: "\(version.n)", why: "\(error.localizedDescription)")
                return false
            }
        } catch {
            guard gen == accountGeneration else { return false }
            versionErrors[tafID] = sw.draft == nil
                ? Words.Version.notLive(n: "\(version.n)", why: "\(error.localizedDescription)")
                : Words.Version.installUnfinished(n: "\(version.n)", why: "\(error.localizedDescription)")
            return false
        }
        guard let live else { return false }
        checksNotMoved[tafID] = live.notMoved.map { NotMovedCheck(n: version.n, notMoved: $0) }
        await loadVersions(tafID)
        guard gen == accountGeneration else { return false }
        // Every install changes what the taf is: a version that brought a Card changed its limits, and any version can
        // change when it runs. The list is read again, so its page shows the new Card, and Home its next run and state,
        // at once, not after the app is reopened.
        await refresh()
        guard gen == accountGeneration else { return false }
        // Live: now Coach's held install of this version is approved, wherever the install came from (Needs you, the
        // dial, Setup, the taf's page), so it never stays waiting in Needs you. The version is live (`installed`). It's
        // signed with the Face ID this install just took, when it took one (its live POST or its Card signed here);
        // after a plain tap, or under a Card already confirmed, the answer asks for its own.
        if let answering = approving ?? heldCoachInstall(of: tafID, n: version.n) {
            await answer(answering, with: .approveOnce, confirmed: signedLive != nil || cardSigned, installed: true)
        }
        return gen == accountGeneration
    }

    /// Whether tafs cloud refused an install for the app event it carried (400 or 409 with `event_…` or
    /// `one_pair_per_install`): nothing was made, and the install goes again on its own. Any other refusal is said.
    nonisolated static func carriedPairRefused(_ e: TafsCloud.CloudError) -> Bool {
        guard e.status == 400 || e.status == 409, let code = e.code else { return false }
        return code.hasPrefix("event_") || code == "one_pair_per_install"
    }

    /// The one app event an install carries (docs/doors.md, "An app event at install"): its stop on the dial, its
    /// connection, the account it's heard on, its event and its filters, as the version's dial serves them.
    struct CarriedEvent: Equatable {
        let trigger: String
        let grant: String
        let account: String
        let event: String
        let config: [String: JSONValue]
    }

    /// Which app event version `n` carries at install, from its dial and the live one, as Android's `eventToCarry`:
    /// the one app event still waiting for its yes (`needed`), its stop a well-formed `trg_event_<n>`, heard through this
    /// taf's own connected grant with an account. Only one the version brings or changes is carried: one the live dial
    /// already wakes on, the same through the same connection with the same filters, is a line the change's card needn't
    /// draw, and a Face ID never signs what its card didn't show; that one keeps its own card. None, or more than one:
    /// nothing is carried, and the install goes as before.
    nonisolated static func eventToCarry(version: TafsCloud.Knob, live: TafsCloud.Knob, grants: [PlanqueClient.Grant],
                                         agent: String) -> CarriedEvent? {
        let waiting = version.wakes.filter { $0.kind == "app_event" && $0.approval?.state == "needed" }
        guard waiting.count == 1, let item = waiting.first, let approval = item.approval,
              item.id.range(of: #"^trg_event_[1-9][0-9]{0,3}$"#, options: .regularExpression) != nil,
              !approval.event.isEmpty else { return nil }
        let unchanged = live.wakes.contains { w in
            guard w.kind == "app_event", let a = w.approval else { return false }
            return a.grant == approval.grant && a.event == approval.event && a.config == approval.config
        }
        guard !unchanged,
              let grant = grants.first(where: { $0.id == approval.grant && $0.connected && $0.request.agent == agent }),
              let account = grant.account, !account.isEmpty else { return nil }
        return CarriedEvent(trigger: item.id, grant: approval.grant, account: account, event: approval.event, config: approval.config)
    }

    /// The app event version `n` of this taf carries at install, read now from both dials: none when this phone can't
    /// sign planque's half, or either dial can't be read.
    func eventToCarry(_ tafID: UUID, version n: Int) async -> CarriedEvent? {
        guard mode == .kiff, sessionHasKey, planqueReady, let c = cloudTaf(for: tafID), let agent = c.kiffAgent, !agent.isEmpty else { return nil }
        guard let version = try? await cloud.knob(c.id, version: n), let live = try? await cloud.knob(c.id) else { return nil }
        return Self.eventToCarry(version: version, live: live, grants: grants, agent: agent)
    }

    /// Coach's held install of version `n` of this taf, if KIFF holds one: matched on KIFF's own record of the held call,
    /// the taf's id and the version both exactly, never on Coach's words or a name, and only Coach's own call
    /// (`KIFFMapping.install`). One read only in part stays its own item in Needs you.
    func heldCoachInstall(of tafID: UUID, n: Int) -> HeldCall? {
        guard let c = cloudTaf(for: tafID) else { return nil }
        return Self.heldCoachInstall(in: held, taf: c.id, n: n)
    }

    /// The match itself, on the held list: tafs cloud's id for the taf and the version, both exactly; not one partly read.
    nonisolated static func heldCoachInstall(in held: [HeldCall], taf: String, n: Int) -> HeldCall? {
        held.first { $0.install?.taf == taf && $0.install?.n == n && $0.partlyRead != true }
    }

    /// A version a plain tap installs (`TafsCloud.VersionChange.installsOnTap`), waiting on the owner: what it changes
    /// (`version.tap_words`, or `version.tap_narrow`) and its own note, shown with Install and Cancel before anything goes
    /// live. Answered once; a new one answers the one before it with Cancel.
    struct TapInstall: Identifiable {
        let id = UUID()
        let n: Int
        let line: String
        let note: String?
        fileprivate let answer: (Bool) -> Void
        /// The alert's text: what it changes, then the version's note.
        var message: String {
            [line, note.map { Words.Version.numberNote(version: "\(n)", note: $0) }].compactMap { $0 }.joined(separator: "\n\n")
        }
    }

    @Published private(set) var tapInstall: TapInstall?

    /// Shows what a tap-installed version changes and waits for Install (true) or Cancel (false).
    func askTapInstall(n: Int, change: TafsCloud.VersionChange, note: String?) async -> Bool {
        answerTapInstall(false)
        let note = Self.askNote(note)
        return await withCheckedContinuation { continuation in
            var answered = false
            tapInstall = TapInstall(n: n, line: Self.tapLine(change), note: note) { ok in
                guard !answered else { return }
                answered = true
                continuation.resume(returning: ok)
            }
        }
    }

    /// The owner's answer to the tap install on screen; nothing when none is. With none on screen it changes nothing at all:
    /// the alert's binding answers false whenever SwiftUI resets it, and a nil written over nil still publishes, which
    /// redraws every view the model drives while another alert (a link's question in an answer) is presenting.
    func answerTapInstall(_ ok: Bool) {
        guard let asked = tapInstall else { return }
        tapInstall = nil
        asked.answer(ok)
    }

    /// What a tap-installed version changes, in the owner's words: only how the taf is told to work, or a Card that
    /// allows nothing new.
    static func tapLine(_ change: TafsCloud.VersionChange) -> String {
        change.kind == "narrow" ? Words.Version.tapNarrow : Words.Version.tapWords
    }

    /// Drops a taf's switch under way, while its Card isn't confirmed: the live version
    /// stays and the taf runs again. Once its Card is confirmed, tafs cloud ends the switch
    /// instead. Either way the versions are read again.
    func cancelSwitch(_ tafID: UUID) async {
        guard mode == .kiff, let c = cloudTaf(for: tafID) else { return }
        let gen = accountGeneration
        do { try await cloud.cancelSwitch(c.id) } catch {
            guard gen == accountGeneration else { return }
            versionErrors[tafID] = Words.Version.switchNotCancelled(why: "\(error.localizedDescription)")
        }
        await loadVersions(tafID)
    }

    // MARK: Trying a version (kiff/tafs#173)

    /// Each taf's open trial: the owner chats with one version under a trial Card of its
    /// own, while the live version keeps its schedule, Card and budget.
    @Published private(set) var openTrials: [UUID: TafsCloud.OpenTrial] = [:]
    /// Each open trial's chat, by its own id, to its taf. The trial is its own entry in
    /// the main menu, and its chat is the taf's chat view on that id: one universal chat.
    @Published private(set) var trialChats: [UUID: UUID] = [:]
    @Published var trialErrors: [UUID: String] = [:]
    /// The tafs whose trial is starting, installing or ending, so one tap does one thing.
    @Published private(set) var trialBusy: Set<UUID> = []
    /// A version tried with no Card of its own, as its taf's last Try said: tafs cloud's lines for the Try sheet.
    struct CardlessTry: Equatable {
        let n: Int
        let words: [String]
    }
    /// Each taf's last Try that answered its version is tried with no Card (a taf that works only from its doors).
    @Published private(set) var cardlessTries: [UUID: CardlessTry] = [:]

    /// tafs cloud's lines for trying version `n` of a taf with no Card, when its last Try said so; nil otherwise.
    func cardlessTry(_ tafID: UUID, version n: Int) -> [String]? {
        cardlessTries[tafID].flatMap { $0.n == n ? $0.words : nil }
    }

    /// Notes what Try answered for version n: a version tried with no Card keeps tafs cloud's lines, and anything else
    /// forgets an earlier one.
    private func noteTry(_ answer: TafsCloud.TrialTry, n: Int, of tafID: UUID) {
        if case .cardless(let words) = answer { cardlessTries[tafID] = CardlessTry(n: n, words: words) } else { cardlessTries[tafID] = nil }
    }

    /// The id of a taf's open trial's chat; nil when it has none.
    func trialChat(of tafID: UUID) -> UUID? {
        trialChats.first { $0.value == tafID }?.key
    }

    /// The taf a trial's chat belongs to, when `id` is one.
    func tafOfTrialChat(_ id: UUID) -> UUID? { trialChats[id] }

    /// A trial's chat drawn as its taf, named as the menu names it: "Refunds · Trying v2".
    /// A request the app itself dropped (the screen went away): nothing to tell the owner.
    static func cancelled(_ error: Error) -> Bool {
        error is CancellationError || (error as? URLError)?.code == .cancelled
    }

    private func trialTaf(_ id: UUID) -> Taf? {
        guard let tafID = trialChats[id], let trial = openTrials[tafID],
              var taf = tafs.first(where: { $0.id == tafID }) else { return nil }
        taf.id = id
        taf.name = "\(taf.name) · v\(trial.n)"
        taf.badge = trial.label ?? Words.Version.Trial.badge
        taf.now = [trial.title ?? Words.Version.Trial.trying(n: "\(trial.n)"), trial.ends.map { Words.Version.Trial.endsIfUnused(date: "\($0.shown(date: .abbreviated, time: .omitted))") }]
            .compactMap { $0 }.joined(separator: " · ")
        return taf
    }

    /// Reads a taf's open trial. A trial that ended elsewhere (Install, Go back, a week
    /// unused) leaves the menu here too.
    func loadTrial(_ tafID: UUID) async {
        guard mode == .kiff, let c = cloudTaf(for: tafID) else { return }
        let gen = accountGeneration
        do {
            let open = try await cloud.openTrial(c.id)
            guard gen == accountGeneration else { return }
            setTrial(open, of: tafID)
        } catch {
            guard gen == accountGeneration, !Self.cancelled(error) else { return }
            trialErrors[tafID] = Words.Version.Trial.notRead(why: "\(error.localizedDescription)")
        }
    }

    private func setTrial(_ open: TafsCloud.OpenTrial?, of tafID: UUID) {
        openTrials[tafID] = open
        let chat = trialChat(of: tafID)
        if open == nil, let chat {
            trialChats[chat] = nil
            chats[chat] = nil; chatStates[chat] = nil; chatErrors[chat] = nil; chatSent[chat] = nil
        } else if open != nil, chat == nil {
            trialChats[UUID()] = tafID
        }
    }

    /// The Card a trial of version n runs under, as the owner reads it before Face ID: the
    /// draft tafs cloud prepares for it. Nil with `trialErrors` when it can't be read; nil with
    /// `cardlessTry` when the version is tried with no Card, which is no error.
    func trialCard(_ version: TafsCloud.Version, of tafID: UUID) async -> KIFFClient.AgentDraft? {
        guard mode == .kiff, let tenant = kiffTenant, let c = cloudTaf(for: tafID) else { return nil }
        let gen = accountGeneration
        kiff.tenant = tenant
        do {
            let (answer, moved) = try await cloud.trialDraftAndCheck(c.id, version: version.n)
            guard gen == accountGeneration else { return nil }
            noteTry(answer, n: version.n, of: tafID)
            trialChecks[tafID] = moved.map { TrialCheck(n: version.n, moved: $0) }
            guard let id = answer.draft else { return nil }
            let draft = try await kiff.draft(id: id)
            guard gen == accountGeneration else { return nil }
            return draft
        } catch {
            guard gen == accountGeneration else { return nil }
            trialErrors[tafID] = Words.Version.Trial.cardNotRead(n: "\(version.n)", why: "\(error.localizedDescription)")
            return nil
        }
    }

    /// Starts trying version n (kiff/tafs#173): tafs cloud gives the draft of its trial
    /// Card, the owner read it (`shownDraft`, its version), one Face ID confirms it in KIFF
    /// as a trial, and the trial opens. Returns its chat's id. A version tried with no Card
    /// (`shownDraft` "", as its Try sheet said) has nothing to confirm in KIFF, so no Face ID:
    /// tafs cloud works the case out again as it opens it.
    func startTrying(_ version: TafsCloud.Version, of tafID: UUID, shownDraft: String) async -> UUID? {
        guard mode == .kiff, let tenant = kiffTenant, let c = cloudTaf(for: tafID), let taf = taf(tafID) else { return nil }
        guard !version.live, trialBusy.insert(tafID).inserted else { return nil }
        defer { trialBusy.remove(tafID) }
        trialErrors[tafID] = nil
        guard sessionHasKey else {
            trialErrors[tafID] = Words.Connect.startConnectedToolsIphoneFirst
            return nil
        }
        let gen = accountGeneration
        let signer = self.signer
        kiff.tenant = tenant
        defer { kiff.setupSigner = nil }
        let answer: TafsCloud.TrialTry
        do {
            let (a, moved) = try await cloud.trialDraftAndCheck(c.id, version: version.n)
            answer = a
            if gen == accountGeneration {
                noteTry(a, n: version.n, of: tafID)
                trialChecks[tafID] = moved.map { TrialCheck(n: version.n, moved: $0) }
            }
        } catch {
            guard gen == accountGeneration else { return nil }
            trialErrors[tafID] = Words.Version.Trial.cantTry(n: "\(version.n)", why: "\(error.localizedDescription)")
            return nil
        }
        guard gen == accountGeneration else { return nil }
        guard let draftID = answer.draft else {
            // Tried with no Card, as the sheet said ("" shown): nothing to confirm in KIFF, so no Face ID. A sheet that
            // showed a Card reads again, never starts a trial it didn't say.
            guard shownDraft.isEmpty else {
                trialErrors[tafID] = Words.Version.Trial.changed
                return nil
            }
            do {
                let open = try await cloud.openTrial(c.id, version: version.n, draft: nil)
                guard gen == accountGeneration else { return nil }
                setTrial(open, of: tafID)
                return trialChat(of: tafID)
            } catch {
                guard gen == accountGeneration else { return nil }
                trialErrors[tafID] = Words.Version.Trial.notStarted(n: "\(version.n)", why: "\(error.localizedDescription)")
                return nil
            }
        }
        let draft: KIFFClient.AgentDraft
        do {
            draft = try await kiff.draft(id: draftID)
        } catch {
            guard gen == accountGeneration else { return nil }
            trialErrors[tafID] = Words.Version.Trial.cantTry(n: "\(version.n)", why: "\(error.localizedDescription)")
            return nil
        }
        guard gen == accountGeneration else { return nil }
        // What the owner read is what Face ID signs: changed since, it's read again.
        guard draft.version == shownDraft else {
            changedVersionCards[tafID] = draft
            trialErrors[tafID] = Words.Version.Trial.changed
            return nil
        }
        do {
            _ = try await signer.sign(Data("tafs.trial.v1|\(tenant)|\(draft.id)|\(draft.version)".utf8),
                                      reason: Words.Version.Trial.prompt(n: "\(version.n)", taf: "\(taf.name)"), grants: true)
        } catch { return nil }
        guard gen == accountGeneration else { return nil }
        kiff.setupSigner = { try signer.signConfirmed($0) }
        do {
            let confirmed = try await kiff.confirmDraftAsTrial(id: draft.id, version: draft.version)
            // Only a KIFF that runs trials answers "trying"; anything else is never taken
            // for a trial.
            guard confirmed.status == "trying" else {
                guard gen == accountGeneration else { return nil }
                trialErrors[tafID] = confirmed.status == "confirmed"
                    ? Words.Version.NotATrial.confirmed
                    : Words.Version.NotATrial.other(status: "\(confirmed.status)")
                await loadVersions(tafID)
                return nil
            }
            let open = try await cloud.openTrial(c.id, version: version.n, draft: draft.id)
            guard gen == accountGeneration else { return nil }
            setTrial(open, of: tafID)
            return trialChat(of: tafID)
        } catch {
            guard gen == accountGeneration else { return nil }
            trialErrors[tafID] = Words.Version.Trial.notStarted(n: "\(version.n)", why: "\(error.localizedDescription)")
            return nil
        }
    }

    /// The open try's Card as KIFF holds it now, for the install's own question: what its yes signs is drawn there. Nil for a
    /// try with no Card, or one that can't be read.
    func trialInstallDraft(_ tafID: UUID) async -> KIFFClient.AgentDraft? {
        if mode == .sample, Screenshots.trialInstall { return openTrials[tafID] == nil ? nil : sampleTrialDraft }
        guard mode == .kiff, let tenant = kiffTenant, let open = openTrials[tafID], !open.isCardless else { return nil }
        let gen = accountGeneration
        kiff.tenant = tenant
        guard let draft = try? await kiff.draft(id: open.draft), gen == accountGeneration else { return nil }
        return draft
    }

    /// Install (kiff/tafs#173): one Face ID confirms the trial's Card live in KIFF, then the
    /// version goes live and the trial ends, its chat deleted. A trial with no Card of its own
    /// has none to confirm: its install is `…/live`'s for a version with no Card draft, the
    /// approval key signing the POST behind Face ID (tafs cloud ignores it on a plain tap).
    /// `shownDraft`: the version of the try's Card that the install's question drew (`trialInstallDraft`). Its yes signs that
    /// version alone: one that moved since, or a question that drew none, signs nothing and says so.
    @discardableResult
    func installTrial(_ tafID: UUID, shownDraft: String? = nil) async -> Bool {
        guard mode == .kiff, let tenant = kiffTenant, let c = cloudTaf(for: tafID), let taf = taf(tafID),
              let open = openTrials[tafID] else { return false }
        // A view-only session installs no trial: nothing is asked or sent, and it says why.
        guard !approvalViewOnly else {
            trialErrors[tafID] = approvalKeyLostWords
            return false
        }
        guard trialBusy.insert(tafID).inserted else { return false }
        defer { trialBusy.remove(tafID) }
        trialErrors[tafID] = nil
        let gen = accountGeneration
        let signer = self.signer
        kiff.tenant = tenant
        defer { kiff.setupSigner = nil }
        // The read its check moves to, as its Try named it and the install dialog showed it: carried back, or none.
        let check = trialChecks[tafID].flatMap { $0.n == open.n ? $0.moved : nil }
        do {
            let installed: (ended: TafsCloud.TrialSummary, notMoved: TafsCloud.CheckNotMoved?)
            if open.isCardless {
                let request = try cloud.installRequest(c.id, check: check)
                let signature: String
                do {
                    signature = try await signDoorRequest(method: "POST", path: request.path, body: request.body,
                                                          reason: Words.Version.Prompt.use(n: "\(open.n)", taf: "\(taf.name)"))
                } catch { return false }   // backed out: the trial stays open
                guard gen == accountGeneration else { return false }
                installed = try await cloud.installTrial(signed: TafsCloud.SignedLive(path: request.path, body: request.body, signature: signature))
            } else {
                let draft = try await kiff.draft(id: open.draft)
                guard gen == accountGeneration else { return false }
                if !draft.confirmed {
                    // Only the version its question drew: one that moved since, or none drawn, signs nothing.
                    guard draft.version == shownDraft else {
                        trialErrors[tafID] = Words.Version.outOfDateCard
                        return false
                    }
                    // A job signed with it that can't be drawn: nothing signed unread, and the try says why.
                    if draft.jobUnshown {
                        trialErrors[tafID] = Words.Approval.askCantApproveHere
                        return false
                    }
                    do {
                        _ = try await signer.sign(Data("tafs.cards.v1|\(tenant)|\(draft.id)|\(draft.version)".utf8),
                                                  reason: Words.Version.Prompt.install(n: "\(open.n)", taf: "\(taf.name)"), grants: true)
                    } catch { return false }
                    guard gen == accountGeneration else { return false }
                    kiff.setupSigner = { try signer.signConfirmed($0) }
                    _ = try await kiff.confirmDraft(id: draft.id, version: draft.version)
                }
                installed = try await cloud.installTrial(c.id, check: check)
            }
            if gen == accountGeneration { checksNotMoved[tafID] = installed.notMoved.map { NotMovedCheck(n: open.n, notMoved: $0) } }
        } catch {
            guard gen == accountGeneration else { return false }
            trialErrors[tafID] = Words.Version.Trial.installUnfinished(n: "\(open.n)", why: "\(error.localizedDescription)")
            return false
        }
        guard gen == accountGeneration else { return false }
        setTrial(nil, of: tafID)
        trialChecks[tafID] = nil
        await loadVersions(tafID)
        return true
    }

    /// Go back (kiff/tafs#173): KIFF ends the trial's Cards, the trial's chat is deleted, and
    /// the live version stays as it was. It takes authority away, so no Face ID. A trial with
    /// no Card of its own has nothing in KIFF to end: only tafs cloud is told.
    @discardableResult
    func goBackFromTrial(_ tafID: UUID) async -> Bool {
        guard mode == .kiff, let c = cloudTaf(for: tafID), openTrials[tafID] != nil else { return false }
        guard trialBusy.insert(tafID).inserted else { return false }
        defer { trialBusy.remove(tafID) }
        trialErrors[tafID] = nil
        let gen = accountGeneration
        guard let tenant = kiffTenant, let open = openTrials[tafID] else { return false }
        let signer = self.signer
        kiff.tenant = tenant
        kiff.setupSigner = { try signer.signConfirmed($0) }
        defer { kiff.setupSigner = nil }
        do {
            if !open.isCardless { try await kiff.endTrial(draft: open.draft) }
            _ = try await cloud.endTrial(c.id)
        } catch {
            guard gen == accountGeneration else { return false }
            trialErrors[tafID] = Words.Version.Trial.notEnded(why: "\(error.localizedDescription)")
            return false
        }
        guard gen == accountGeneration else { return false }
        setTrial(nil, of: tafID)
        trialChecks[tafID] = nil
        await loadVersions(tafID)
        return true
    }

    // MARK: Chat

    /// Each taf's thread, oldest first: the owner's messages and the taf's replies.
    @Published private(set) var chats: [UUID: [TafsCloud.ChatMessage]] = [:]
    /// The tafs a message is on its way to, so one is sent at a time.
    @Published private(set) var chatSending: Set<UUID> = []
    /// No internet, as the phone says (`watchNetwork`): a chat says so above its box, and what's sent waits
    /// (design/no-internet-mockup).
    @Published var offline = false
    /// What waits for the internet, in the order it was written (`WaitingMessage`): in memory only, never on the disk.
    @Published var waitingMessages: [WaitingMessage] = []
    /// What waits for the internet in Coach's conversations (`WaitingCoachMessage`), each with the one it was written in.
    @Published var waitingCoach: [WaitingCoachMessage] = []
    /// The phone's network watch, one for the app (`watchNetwork`).
    var networkWatch: NWPathMonitor?
    /// Whether `sendWaiting` is at work: one at a time, so nothing goes twice.
    var sendingWaiting = false
    /// Coach's waiting messages are on their way (`sendWaitingCoach`): one loop at a time, so they go in order.
    var sendingWaitingCoach = false
    @Published var chatErrors: [UUID: String] = [:]
    /// A taf chat's refusal for want of a plan, kept while it's the chat's line (`planPrompt`, kiff/tafs#2190).
    @Published var chatPlanNeeded: [UUID: String] = [:]
    /// How long a sample taf takes to answer; tests set it to zero, and the UI tests slow it.
    var sampleReplyDelay: UInt64 = Screenshots.sampleReplySeconds.map { UInt64($0 * 1_000_000_000) } ?? 700_000_000
    /// How many parts a UI test has let the stepped sample answer go on to (`Screenshots.sampleReplyStepped`).
    private(set) var sampleStepsGiven = 0
    /// A UI test saw the sample answer's part: it goes on to the next.
    func sampleNextStep() { sampleStepsGiven += 1 }
    /// Waits for the UI test's `n`th step, at most five minutes; false once the session changed or the sample ended.
    private func sampleStep(_ n: Int, current: () -> Bool) async -> Bool {
        for _ in 0..<3000 where sampleStepsGiven < n {
            try? await Task.sleep(nanoseconds: 100_000_000)
            guard current(), mode == .sample else { return false }
        }
        return current() && mode == .sample
    }

    static let chatLimit = 2000

    /// A taf can chat in sample mode, and on KIFF once tafs cloud runs it.
    func canChat(_ tafID: UUID) -> Bool {
        mode == .sample || cloudTaf(for: tafID) != nil
    }

    /// Reloads a taf's thread. On KIFF it comes from tafs cloud; in sample mode it lives here.
    func loadChat(_ tafID: UUID) async {
        if mode == .sample {
            if chats[tafID] == nil, let taf = taf(tafID) { chats[tafID] = [sampleMessage(.taf, Self.sampleHello(taf))] }
            return
        }
        guard let c = cloudTaf(for: tafID) else { return }
        let gen = accountGeneration
        let result: Result<TafsCloud.Thread, Error>
        do {
            result = .success(trialChats[tafID] != nil ? try await cloud.trialConversation(c.id) : try await cloud.conversation(c.id))
        } catch { result = .failure(error) }
        // An answer for a session that has since ended (signed out, another account) is dropped.
        guard gen == accountGeneration, mode == .kiff else { return }
        switch result {
        case .success(let thread):
            // What the owner sent stays on screen until the thread has it (kiff/tafs#138, 48).
            let (messages, waiting) = SentMessages.merge(thread.messages, sent: chatSent[tafID] ?? [], steering: thread.steering, now: clock())
            chatSent[tafID] = waiting.isEmpty ? nil : waiting
            chats[tafID] = messages
            chatErrors[tafID] = nil
            // A run seen at work here is over now: what it did reaches the Card and the record.
            if chatStates[tafID]?.working != nil, thread.working == nil { Task { await refresh() } }
            // A stopped session that tafs cloud no longer has at work is done with.
            if let stopped = chatStates[tafID]?.stopped, thread.working != stopped { chatStates[tafID]?.stopped = nil }
            chatStates[tafID, default: ChatState()].working = thread.working
            chatStates[tafID]?.workingRun = thread.workingRun
            chatStates[tafID]?.steering = thread.steering
            chatStates[tafID]?.askCoach = thread.askCoach
            chatStates[tafID]?.loopCards = thread.loopCards
            chatStates[tafID]?.questions = thread.questions
            chatStates[tafID]?.runFailed = thread.failed
            chatStates[tafID]?.results = thread.results
            chatStates[tafID]?.handling = thread.handling
            chatStates[tafID]?.handlingCount = thread.handlingCount
            chatStates[tafID]?.runEnded = thread.ended
            chatStates[tafID]?.voiceAvailable = thread.voiceAvailable
            // The thread is the source: tafs cloud says when the latest run stopped at a cap, and a
            // run at work, or one that answered since, is past it.
            chatStates[tafID]?.capped = thread.working == nil ? thread.capped?.stop : nil
            settleChatAwaiting(tafID)
            settleSteering(tafID)
        case .failure(let error):
            chatErrors[tafID] = Words.Chat.threadNotLoaded(why: "\(error.localizedDescription)")
            return
        }
    }

    /// Sends the owner's message to the taf. It shows at once; on KIFF the thread is then
    /// reloaded from tafs cloud, where the taf's answer arrives as it works.
    @discardableResult
    func sendChat(_ text: String, to tafID: UUID) async -> Bool { await deliverChat(text, to: tafID) == .sent }

    /// `files` go with the message (kiff/tafs#209): a message may be files alone. One with
    /// files that doesn't go is left with the composer, files and all, rather than kept unsent.
    /// A send that went through ticks (Haptics), whichever way it went; one kept unsent warns.
    /// `messageID`: the message's own id (docs/chat.md, "One message, one id"), the same on its stream and on
    /// the plain send that takes its place; a new one for each message the owner composes.
    private func deliverChat(_ text: String, to tafID: UUID, files: [TafsCloud.AttachmentRef] = [], messageID: UUID = UUID()) async -> Delivery {
        let delivery = await deliverChatOnce(text, to: tafID, files: files, messageID: messageID)
        Haptics.play(delivery.feel)
        return delivery
    }

    private func deliverChatOnce(_ text: String, to tafID: UUID, files: [TafsCloud.AttachmentRef], messageID: UUID) async -> Delivery {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty || !files.isEmpty else { return .notTried }
        guard text.count <= Self.chatLimit else {
            chatErrors[tafID] = Words.Chat.tooLong(count: Self.chatLimit)
            return .notTried
        }
        guard chatSending.insert(tafID).inserted else { return .notTried }
        defer { chatSending.remove(tafID) }
        let gen = accountGeneration
        /// After each wait: is this still the session the message was sent in?
        func current() -> Bool { gen == accountGeneration }
        chatErrors[tafID] = nil
        let latest = chats[tafID]?.map(\.at).max()
        // The card above the input when the person sent, before their own line stands below it.
        let answers = files.isEmpty ? Self.openQuestionAbove(chatItems(tafID)) : nil
        let pending = TafsCloud.ChatMessage(at: SentMessages.stamp(after: latest, now: clock()), from: .owner, text: text, session: "pending",
                                            attachments: files)
        chats[tafID, default: []].append(pending)
        if mode != .sample { chatSent[tafID, default: []].append(pending) }

        if mode == .sample, Screenshots.sampleSendFails {
            // For the UI test only: the message isn't sent, as when tafs cloud can't be reached.
            chats[tafID]?.removeAll { $0.id == pending.id }
            keepUnsent(text, tafID, why: Words.Chat.notOnCloud)
            return .kept
        }
        if mode == .sample {
            // The sample answers as a taf does (kiff/tafs#285): it thinks, takes a step, then
            // writes, into the live answer; then the answer is the thread's, with its work.
            let reply = sampleReply(to: text, tafID: tafID)
            let started = clock()
            let beat = sampleReplyDelay / 2
            func wait() async -> Bool {
                if beat > 0 { try? await Task.sleep(nanoseconds: beat) }
                return current() && mode == .sample
            }
            chatStates[tafID, default: ChatState()].live = LiveAnswer(started: started)
            if Screenshots.sampleReplyStepped {
                // Each part stays until the UI test has seen it: working (step 1), then writing (step 2), then done.
                let first = sampleStepsGiven
                chatStates[tafID]?.live?.thinking += Words.Sample.Reply.lookingLately
                chatStates[tafID]?.live?.began("memory", words: tafActivityWords("memory"), call: "sample-1")
                guard await sampleStep(first + 1, current: current) else { return .notTried }
                chatStates[tafID]?.live?.ended("sample-1", .done)
                let words = reply.split(separator: " ", omittingEmptySubsequences: false)
                chatStates[tafID]?.live?.text = words.prefix(max(1, words.count / 2)).joined(separator: " ")
                chatStates[tafID]?.live?.thinking = ""
                guard await sampleStep(first + 2, current: current) else { return .notTried }
                chatStates[tafID]?.live?.text = words.joined(separator: " ")
            } else if beat > 0 {
                for line in [Words.Sample.Reply.lookingLately, Words.NeedsYou.answerNamesEach] {
                    guard await wait() else { return .notTried }
                    chatStates[tafID]?.live?.thinking += line
                }
                guard await wait() else { return .notTried }
                chatStates[tafID]?.live?.began("memory", words: tafActivityWords("memory"), call: "sample-1")
                guard await wait() else { return .notTried }
                chatStates[tafID]?.live?.ended("sample-1", .done)
                for word in reply.split(separator: " ", omittingEmptySubsequences: false) {
                    try? await Task.sleep(nanoseconds: beat / 12)
                    guard current(), mode == .sample else { return .notTried }
                    let t = chatStates[tafID]?.live?.text ?? ""
                    chatStates[tafID]?.live?.text = t.isEmpty ? String(word) : t + " " + word
                    chatStates[tafID]?.live?.thinking = ""
                }
            }
            guard current(), mode == .sample else { return .notTried }
            let ms = Int(clock().timeIntervalSince(started) * 1000)
            var answer = sampleMessage(.taf, reply)
            if beat > 0 { answer.work = TafsCloud.Work(ms: ms, steps: [.init(tool: "memory")]) }
            // The message shown while it worked gives way to the thread's stored copy, under
            // another id, as tafs cloud's reload does at a run's end (the 859 test's blank chat).
            if let i = chats[tafID]?.firstIndex(of: pending) {
                chats[tafID]?[i] = TafsCloud.ChatMessage(at: pending.at, from: .owner, text: text, session: "sample", attachments: files)
            }
            chats[tafID, default: []].append(answer)
            chatStates[tafID]?.live = nil
            return .sent
        }
        guard let c = cloudTaf(for: tafID) else {
            chats[tafID]?.removeAll { $0.id == pending.id }
            chatSent[tafID]?.removeAll { $0.id == pending.id }
            chatErrors[tafID] = Words.Chat.notOnCloud
            return .notTried
        }
        chatStates[tafID, default: ChatState()].ended = nil
        chatStates[tafID]?.endedRun = nil
        chatStates[tafID]?.wentThrough = []
        chatStates[tafID]?.failedWhy = nil
        chatStates[tafID]?.capped = nil
        do {
            // Streamed, so the taf's words show as it writes them (#64); sent plainly
            // when the stream can't open.
            // A trial's turn runs in the background, and its chat reloads as it goes.
            // A line under an open question goes plainly with it: the stream refuses one (`answers_not_streamed`).
            if trialChats[tafID] == nil, answers == nil, let events = try await openStream(c.id, text: text, files: files, messageID: messageID) {
                guard current() else { return .notTried }
                chatStates[tafID, default: ChatState()].awaiting = clock()
                chatStates[tafID]?.live = LiveAnswer(started: clock())
                chatStreamWorks = true
                let sent = pending.id
                chatStreams[tafID] = Task { await self.followChatStream(events, tafID: tafID, text: text, gen: gen, sent: sent) }
                clearBusyUnsent(tafID)
                return .sent
            }
            if trialChats[tafID] != nil {
                _ = try await cloud.trialMessage(c.id, text: text)
            } else {
                let sent = try await cloud.sendMessage(c.id, text: text, files: files, messageID: messageID, answers: answers)
                if current(), let id = sent.message?.id { markSent(pending.id, serverID: id, in: tafID) }
            }
            guard current() else { return .notTried }
            chatStates[tafID, default: ChatState()].awaiting = clock()
            clearBusyUnsent(tafID)
            await loadChat(tafID)
            return .sent
        } catch let e as TafsCloud.CloudError where e.status == 429 && e.words == nil {
            guard current() else { return .notTried }
            chats[tafID]?.removeAll { $0.id == pending.id }
            chatSent[tafID]?.removeAll { $0.id == pending.id }
            if !files.isEmpty {
                chatErrors[tafID] = Self.busyWords(c.name)
                return .notTried
            }
            keepUnsent(text, tafID, why: Self.busyWords(c.name), busy: true, messageID: TafsCloud.messageID(messageID, after: e))
            return .kept
        } catch let e as TafsCloud.CloudError where e.code == TafsCloud.aiConsentRequired {
            // Refused for want of the AI-data consent: its screen says why, and the message goes
            // back in the composer with its files, with no Not sent row, to send once it's allowed.
            guard current() else { return .notTried }
            chats[tafID]?.removeAll { $0.id == pending.id }
            chatSent[tafID]?.removeAll { $0.id == pending.id }
            return .notTried
        } catch let e as TafsCloud.CloudError where Self.waitsForCredits(e) != nil {
            // The tafs wait for credits: tafs cloud's words, and the message stays in the
            // composer, with no Retry, since sending again changes nothing until they go on.
            guard current() else { return .notTried }
            chats[tafID]?.removeAll { $0.id == pending.id }
            chatSent[tafID]?.removeAll { $0.id == pending.id }
            chatErrors[tafID] = Self.waitsForCredits(e)
            chatPlanNeeded[tafID] = Self.planNeeded(e)
            return .notTried
        } catch {
            guard current() else { return .notTried }
            chats[tafID]?.removeAll { $0.id == pending.id }
            chatSent[tafID]?.removeAll { $0.id == pending.id }
            if !files.isEmpty {
                chatErrors[tafID] = error.localizedDescription
                return .notTried
            }
            keepUnsent(text, tafID, why: error.localizedDescription, halted: Self.haltOf(error),
                       messageID: TafsCloud.messageID(messageID, after: error))
            return .kept
        }
    }

    /// The message on its way takes tafs cloud's id for it, from its send or its stream: the
    /// thread's copy is then found by that id alone (`SentMessages.merge`), never by its words.
    private func markSent(_ localID: String, serverID: String, in tafID: UUID) {
        func mark(_ m: inout TafsCloud.ChatMessage) { if m.id == localID, m.serverID == nil { m.serverID = serverID } }
        if var list = chats[tafID] { for i in list.indices { mark(&list[i]) }; chats[tafID] = list }
        if var list = chatSent[tafID] { for i in list.indices { mark(&list[i]) }; chatSent[tafID] = list }
    }

    /// Coach's message on its way takes tafs cloud's id, as a taf's does (`markSent`).
    private func markSetupSent(_ localID: String, serverID: String) {
        func mark(_ m: inout TafsCloud.ChatMessage) { if m.id == localID, m.serverID == nil { m.serverID = serverID } }
        for i in setupSent.indices { mark(&setupSent[i]) }
        for i in setupThread.messages.indices { mark(&setupThread.messages[i]) }
    }

    // MARK: Attachments (kiff/tafs#209)

    /// The files picked for each chat's next message, as they go up: a taf's chat by the taf's
    /// id, Coach's by `setupFiles`. They go with the message, and are cleared once it's sent.
    @Published private(set) var chatFiles: [String: [PendingFile]] = [:]
    /// Why a file wasn't added, or a message with files didn't go, by chat.
    @Published var fileNotices: [String: String] = [:]
    static let setupFiles = "setup"

    /// Where a chat's files go on tafs cloud: Coach's Setup, or the taf. Nil where nothing can
    /// be attached: sample mode, a trial, or Setup improving a taf, whose first message tafs
    /// cloud writes.
    func filesTarget(_ key: String) -> String? {
        guard mode == .kiff else { return nil }
        if key == Self.setupFiles { return setupImproving == nil ? setupTaf?.id : nil }
        guard let tafID = UUID(uuidString: key), trialChats[tafID] == nil else { return nil }
        return cloudTaf(for: tafID)?.id
    }

    func files(_ key: String) -> [PendingFile] { chatFiles[fileStore(key)] ?? [] }

    /// Where a chat's files are kept: a taf's by its id; Coach's, named `setupFiles` by callers, for each conversation
    /// (`setupFilesKey`), as its box is. A key already taken (`setupFilesKey` captured at Send) passes through.
    private func fileStore(_ key: String) -> String { key == Self.setupFiles ? setupFilesKey : key }

    /// Coach improving a taf holds the files in its tray back: an improvement's first message carries none, since
    /// tafs cloud adds the taf's context to it. The words go alone, the files wait for the next message (once
    /// it's sent, the chat goes on as any other), and the composer says so (`coach.improve_no_files`). Files are
    /// there only when picked before Coach was opened on the taf: its paperclip isn't offered while it improves.
    var improvementHoldsFiles: Bool { setupImproving != nil && !files(Self.setupFiles).isEmpty }

    /// Adds a file to the chat's next message and uploads it: declared to tafs cloud, which
    /// checks its type and size, then its bytes straight to storage. One that can't go says
    /// why in the tray, and is left out of the message.
    func attach(_ file: PreparedFile, to key: String) async {
        guard let target = filesTarget(key) else { return }
        fileNotices[key] = nil
        guard files(key).count < FilePrep.perMessage else {
            fileNotices[key] = Words.Chat.messageCarriesMostFiles(perMessage: "\(FilePrep.perMessage)")
            return
        }
        let pending = PendingFile(id: UUID(), name: file.name, mediaType: file.mediaType, thumbnail: file.thumbnail, state: .uploading,
                                  data: file.data, preview: ChatPhotos.isPhoto(file.mediaType) ? file.data : nil)
        // The conversation it was picked in: the upload may end after another is on screen.
        let store = fileStore(key)
        chatFiles[store, default: []].append(pending)
        await upload(pending.id, file.data, name: file.name, mediaType: file.mediaType, target: target, store: store)
    }

    /// Sends one tray file's bytes up and says how it went, wherever its tray is by then. A file the network kept from
    /// going says so in our own words, keeps its bytes, and goes again by itself once the network is back.
    private func upload(_ id: UUID, _ data: Data, name: String, mediaType: String, target: String, store: String) async {
        let gen = accountGeneration
        let state: PendingFile.State
        var offline = false
        do {
            let (ref, upload) = try await cloud.attach(target, mediaType: mediaType, name: name, size: data.count, sha256: FilePrep.sha256(data))
            try await cloud.upload(data, to: upload)
            state = .ready(ref)
        } catch {
            offline = Self.isOffline(error)
            state = .failed(offline ? Words.SignIn.Relink.noConnection : error.localizedDescription)
        }
        // Wherever the file is now: its conversation may have been named meanwhile, and its box moved with it.
        let at = chatFiles.first(where: { $0.value.contains { $0.id == id } })?.key ?? store
        guard gen == accountGeneration, let i = chatFiles[at]?.firstIndex(where: { $0.id == id }) else { return }
        chatFiles[at]?[i].state = state
        chatFiles[at]?[i].waitsForNetwork = offline
        // Up: its bytes aren't needed again.
        if case .ready = state { chatFiles[at]?[i].data = nil }
        if offline { watchNetworkForFiles() }
    }

    /// A failure for want of a network, not an answer from tafs cloud or storage.
    nonisolated static func isOffline(_ error: Error) -> Bool {
        let network: Set<URLError.Code> = [.networkConnectionLost, .notConnectedToInternet, .timedOut, .cannotConnectToHost,
                                           .cannotFindHost, .dnsLookupFailed, .dataNotAllowed, .internationalRoamingOff]
        return (error as? URLError).map { network.contains($0.code) } ?? false
    }

    /// A tray file that didn't go up goes again, at once: the person tapped it.
    func retryFile(_ id: UUID, in key: String) async {
        let store = fileStore(key)
        // Coach's trays are kept for each conversation ("setup@<box>"), and all go up to Coach's own target.
        let chat = store.hasPrefix(Self.setupFiles + "@") ? Self.setupFiles : store
        guard let target = filesTarget(chat), let i = chatFiles[store]?.firstIndex(where: { $0.id == id }),
              let file = chatFiles[store]?[i], case .failed = file.state, let data = file.data else { return }
        chatFiles[store]?[i].state = .uploading
        chatFiles[store]?[i].waitsForNetwork = false
        await upload(id, data, name: file.name, mediaType: file.mediaType, target: target, store: store)
    }

    /// Every tray file the network kept from going goes again: the network is back.
    func retryFilesWaitingForNetwork() async {
        for (store, files) in chatFiles {
            for file in files where file.waitsForNetwork { await retryFile(file.id, in: store) }
        }
    }

    /// Watches for the network to come back once a file failed for want of it; one watch for the app.
    private var filesNetwork: NWPathMonitor?
    /// Off in the tests, which call `retryFilesWaitingForNetwork` themselves.
    static var watchesNetworkForFiles = true
    private func watchNetworkForFiles() {
        guard Self.watchesNetworkForFiles, filesNetwork == nil else { return }
        let monitor = NWPathMonitor()
        monitor.pathUpdateHandler = { [weak self] path in
            guard path.status == .satisfied else { return }
            Task { @MainActor in await self?.retryFilesWaitingForNetwork() }
        }
        monitor.start(queue: .global(qos: .utility))
        filesNetwork = monitor
    }

    /// A file picked that can't be attached: said in the tray, never uploaded.
    func refuseFile(_ problem: Error, in key: String) {
        fileNotices[key] = problem.localizedDescription
    }

    func removeFile(_ id: UUID, from key: String) {
        let key = fileStore(key)
        chatFiles[key]?.removeAll { $0.id == id }
        if chatFiles[key]?.isEmpty == true { chatFiles[key] = nil }
    }

    /// A file taken out wherever it waits: the tray it was picked in, even when Coach's chat shown now is another one, or
    /// its tray moved to a new key. A photo opened from the tray is removed this way, never by the key of the chat on
    /// screen when Remove is pressed.
    func removePicked(_ id: UUID) {
        for key in chatFiles.keys where chatFiles[key]?.contains(where: { $0.id == id }) == true {
            chatFiles[key]?.removeAll { $0.id == id }
            if chatFiles[key]?.isEmpty == true { chatFiles[key] = nil }
        }
    }

    /// Whether the chat's files are all up: a message waits for the ones still going.
    func filesUploading(_ key: String) -> Bool {
        files(key).contains { $0.state == .uploading }
    }

    /// Whether a file in the chat's tray didn't go up: Send waits until it's tried again and up, or taken out.
    func filesFailed(_ key: String) -> Bool {
        files(key).contains { if case .failed = $0.state { return true } else { return false } }
    }

    /// Why Send waits on a file that didn't go up, in the tray's own words; nil when none failed.
    func failedFileWords(_ key: String) -> String? {
        for file in files(key) { if case .failed(let why) = file.state { return why } }
        return nil
    }

    /// Whether Send waits: while any file is still going up or didn't go up, words or not, so a message never goes
    /// without a file the person sees in its tray (the owner, on 1.3.7: a photo left out, and nothing said); and while
    /// files are ready but the taf (or Coach) is at work, since files go with a message of their own, never into a run.
    func holdsSend(_ key: String, thinking: Bool) -> Bool {
        filesUploading(key) || filesFailed(key) || (thinking && files(key).contains { $0.ref != nil })
    }

    /// The chat's ready files, taken for the message being sent. Ones that failed stay in the tray.
    func takeFiles(_ key: String) -> [PendingFile] {
        let key = fileStore(key)
        let ready = files(key).filter { $0.ref != nil }
        chatFiles[key] = files(key).filter { $0.ref == nil }
        if chatFiles[key]?.isEmpty == true { chatFiles[key] = nil }
        return ready
    }

    /// Puts back files a message didn't take, ahead of any picked since.
    func putBackFiles(_ taken: [PendingFile], _ key: String) {
        guard !taken.isEmpty else { return }
        let key = fileStore(key)
        chatFiles[key] = taken + files(key)
    }

    /// Where files opened full size are copied: removed on sign-out and on an account switch,
    /// so nothing a person attached stays on the phone after them (docs/data.md).
    static let openedFiles = FileManager.default.temporaryDirectory.appendingPathComponent("attachments", isDirectory: true)

    /// Tells the watch to drop its kept copy of Coach's thread (`WatchPush.forget`), with this session's mark; nothing on a
    /// Mac or with no watch. Settable for the tests.
    static var forgetOnWatch: @MainActor () -> Void = {
        WatchPushRelay.toWatch(WatchPush(.forget, at: Date()), mark: PhoneWatchMark.current())
    }

    /// The attachments opened full size, alone: a deleted conversation's copies go with it (`deleteSetupChat`).
    static func removeOpenedAttachments() {
        try? FileManager.default.removeItem(at: openedFiles)
    }

    static func removeOpenedFiles() {
        try? FileManager.default.removeItem(at: openedFiles)
        // The last export's files too: a person's chats never stay on the phone after them.
        try? FileManager.default.removeItem(at: exportedFiles)
        // And Files' copies (`FileCopy`): each goes when its screen closes, but one left by an app killed on that screen
        // goes here, so Delete now's "no copy kept" holds on this phone too.
        try? FileManager.default.removeItem(at: FileCopy.root)
    }

    /// Where Export my chats writes its two files (kiff/tafs#424): removed with the opened files.
    static let exportedFiles = FileManager.default.temporaryDirectory.appendingPathComponent("export", isDirectory: true)

    /// An opened attachment's folder under `openedFiles`: tafs cloud's id kept to ASCII letters, digits, `_` and `-`, so an id
    /// such as `../../Library` stays one folder inside it (as Android's `openFile`, tafs#1737). An id with nothing left is `file`.
    /// Where `openFile` writes a file's copy: its own folder by tafs cloud's id, under its name.
    static func keptCopy(_ ref: TafsCloud.AttachmentRef) -> URL {
        openedFiles.appendingPathComponent(openedFolder(ref.id), isDirectory: true)
            .appendingPathComponent(FileText.name(ref.name, fallback: "file"))
    }

    static func openedFolder(_ id: String) -> String {
        let kept = String(id.unicodeScalars.filter { $0.isASCII && (CharacterSet.alphanumerics.contains($0) || $0 == "_" || $0 == "-") })
        return kept.isEmpty ? "file" : kept
    }

    /// A file the person attached, downloaded to open full size: a temporary copy under its
    /// own name, removed by the system. Nil when it couldn't be read; the notice says why. Neither tafs cloud's id nor the
    /// file's name can reach outside `openedFiles`: the id is one plain folder (`openedFolder`), and the name its last part
    /// (`FileText.name`), a bare `.` or `..` read as `file`.
    /// `quietly`: a photo the thread reads as it draws it says nothing when it can't; a tap on it says why.
    func openFile(_ ref: TafsCloud.AttachmentRef, in key: String, quietly: Bool = false) async -> URL? {
        let target = key == Self.setupFiles ? setupTaf?.id : UUID(uuidString: key).flatMap { cloudTaf(for: $0)?.id }
        guard mode == .kiff, let target else { return nil }
        // A photo the thread already drew is read once: the copy it wrote is the one that opens and is shared.
        let url = Self.keptCopy(ref)
        if FileManager.default.fileExists(atPath: url.path) { return url }
        // Read after a sign-out, it's the session before's: nothing is written where the next one would find it.
        let gen = accountGeneration
        do {
            let data = try await cloud.attachment(target, file: ref.id)
            guard gen == accountGeneration else { return nil }
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try data.write(to: url, options: [.atomic, .completeFileProtection])
            return url
        } catch {
            guard gen == accountGeneration, !quietly else { return nil }
            fileNotices[key] = Words.Chat.File.notOpened(file: "\(ref.name)", why: "\(error.localizedDescription)")
            return nil
        }
    }

    // MARK: A taf's chat, live (kiff/tafs#64)

    /// What a taf's chat holds besides its messages, as Setup's does (#58): the session
    /// at work, the answer as it streams, messages not sent or waiting, and how the
    /// last run ended.
    struct ChatState: Equatable {
        /// The session the taf is at work in, as tafs cloud says; nil when idle.
        var working: String?
        /// Whether Talk can be drawn on this chat, as its read says (`voice.available`); nil until tafs cloud says.
        var voiceAvailable: Bool?
        /// When the owner last wrote, until the taf answers: tafs cloud may not see the run yet.
        var awaiting: Date?
        var live: LiveAnswer?
        var unsent: [UnsentMessage] = []
        /// The taf's ask_coach cards, as its thread has them (kiff/tafs#476, gap 15).
        var askCoach: [TafsCloud.AskCoachCard] = []
        /// The loop cards a run waits on in this chat ("Still reading"), as the thread has them.
        var loopCards: [TafsCloud.LoopCard] = []
        /// Loop cards answered here, by id: they show as answered at once, until the thread's words for it come.
        var loopTaken: Set<String> = []
        /// The taf's own questions (`ask_owner`), as the thread has them.
        var questions: [TafsCloud.TafQuestionCard] = []
        /// Questions answered here with a choice, by id: they take no second tap until the thread's words for it come.
        var questionTaken: Set<String> = []
        /// What runs no person's chat started found, one card per run, as the thread has them (`results`).
        var results: [TafsCloud.RunResult] = []
        /// The taf's running list, as the thread serves it (`handling`, `more`): nil draws nothing.
        var handling: TafsCloud.Handling?
        /// The running list's one line, when tafs cloud sends `handling_count`: a tap opens the full page.
        var handlingCount: TafsCloud.HandlingCount?
        /// How the latest run ended with no answer, as the thread says (`ended`): tafs cloud's words, the chat's last line.
        var runEnded: TafsCloud.RunEnded?
        /// The latest run ended without an answer, as the thread says (`failed`): tafs cloud's words,
        /// the chat's last line. A later read with none clears it.
        var runFailed: TafsCloud.RunFailed?
        /// The run whose stream ended `failed` here (`ended`), as the stream named it; nil when it named none. The
        /// thread's `failed` for that run isn't said again; another run's still is (Android's `ChatEnd.Failed.run`).
        var endedRun: String?
        /// What waits in this chat to go once the taf is done: tafs cloud holds it
        /// (docs/chat.md, `hold`), and sends it as the person's next message. The app keeps no
        /// queue of its own.
        var queued: String? { steering?.held?.text }
        var ended: RunEnd?
        /// What the failed run did before it stopped (kiff/agents#249), said with Retry.
        var wentThrough: [TafsCloud.DoneCall] = []
        /// Why the failed run stopped, in tafs cloud's words, when its `end` sends them
        /// (`ai_unavailable`): said as they are, with Retry.
        var failedWhy: String?
        /// Whether sending the failed run's message again is safe, as its stream's `end` said (`retry`): false hides Try
        /// again at once, before the thread is read; nil (a tafs cloud that doesn't say) leaves it to the thread.
        var endedRetry: Bool?
        /// Retry sends the message again with no word from tafs cloud: for an approval that came after its run ended, and a
        /// switch that stopped a run while it waited, as before (and as Android). The held call itself never ran, but steps
        /// before it may have, and Retry sends the whole message again: gating these on tafs cloud's `retry` too is a
        /// change of its own. A run that failed on its own needs tafs cloud's `failed.retry` (`chatRetryLabel`).
        var retryAsIs = false
        /// The run at work, as tafs cloud says, for writing to it.
        var workingRun: String?
        /// What the owner wrote to the latest run that it hasn't read, as kiff/agents says
        /// (kiff/agents#102): shown until the run reads it, and once it's over, offered
        /// to send again.
        var steering: TafsCloud.Steering?
        /// The unread messages of runs that are over, once dealt with here.
        var settled: Set<String> = []
        /// Where each held call was made in the chat (kiff/tafs#206): the item it came after,
        /// by its held call's key (`heldKey`). Its card, and what became of it, stay there.
        var anchors: [String: String] = [:]
        /// Each held call's key (`heldKey`) by KIFF's decision id, once KIFF was read: the call
        /// stays placed after the owner answers it and it's no longer held.
        var heldKeys: [String: String] = [:]
        /// The session the owner stopped: tafs cloud may still say it's at work until the run
        /// reaches its next step, but here it's over at once (the 755 retest).
        var stopped: String?
        /// The latest run stopped at its cost or turn cap (`cost_cap`, `turn_cap`): the run
        /// writes nothing for it, so the chat says why (the 793 retest: it showed "…").
        var capped: String?
    }
    @Published private(set) var chatStates: [UUID: ChatState] = [:]
    /// Whether a taf's chat has streamed here: its answers then show as written.
    @Published private(set) var chatStreamWorks = false
    private(set) var chatStreams: [UUID: Task<Void, Never>] = [:]

    func chatState(_ tafID: UUID) -> ChatState { chatStates[tafID] ?? ChatState() }

    /// The taf is at work on its chat: show it thinking, and offer Stop. In sample mode,
    /// until the sample answers.
    func chatThinking(_ tafID: UUID) -> Bool {
        guard mode == .kiff else { return awaitingReply(tafID) }
        let s = chatState(tafID)
        let working = s.working.flatMap { $0 == s.stopped ? nil : $0 }
        return working != nil || s.awaiting != nil || s.live != nil
    }

    private func keepUnsent(_ text: String, _ tafID: UUID, why: String, busy: Bool = false, settle: String? = nil, halted: String? = nil,
                            messageID: UUID? = nil) {
        chatStates[tafID, default: ChatState()].unsent.append(UnsentMessage(text: text, why: why, at: clock(), busy: busy, settle: settle,
                                                                            halted: halted, messageID: messageID))
    }

    /// Why a message wasn't sent when the owner wrote too many too fast: the runtime's limit
    /// of 10 in 10 minutes for each person (kiff/agents#220).
    static func busyWords(_ name: String) -> String {
        Words.Chat.tooMany(taf: "\(name)")
    }

    /// A message went through: one kept only because the owner wrote too fast is over too
    /// (the 755 retest), so its warning doesn't stay under everything that follows.
    private func clearBusyUnsent(_ tafID: UUID) {
        chatStates[tafID]?.unsent.removeAll(where: \.busy)
    }

    /// The wait ends once tafs cloud says the taf is at work, once it answered after the
    /// owner wrote, once the run holds the message unread (its row says so), or after two minutes with no sign.
    private func settleChatAwaiting(_ tafID: UUID) {
        guard let since = chatStates[tafID]?.awaiting else { return }
        let answered = chats[tafID]?.contains { $0.from == .taf && $0.at >= since } ?? false
        if Self.awaitEnds(working: chatStates[tafID]?.working != nil, answered: answered,
                          steered: chatStates[tafID]?.steering?.waits == true, since: since, now: clock()) {
            chatStates[tafID]?.awaiting = nil
        }
    }

    /// When the "…" after a message ends, in both chats: the run is at work (tafs cloud then says when it stops), it
    /// answered, the run holds the message unread as steering (its own row says it'll read it, so dots would only wait
    /// beside it), or two minutes passed with no sign.
    nonisolated static func awaitEnds(working: Bool, answered: Bool, steered: Bool, since: Date, now: Date) -> Bool {
        working || answered || steered || now.timeIntervalSince(since) > 120
    }

    /// Draws a taf's stream, as Setup's (#60): text into the live answer; at each tool
    /// call the turn's words are recorded, so the thread is reloaded and the answer
    /// starts again. A stream that drops leaves the thread to show the rest.
    /// `sent`: the local id of the owner's message this stream answers, marked with tafs
    /// cloud's id once the stream names it.
    private func followChatStream(_ events: AsyncThrowingStream<TafsCloud.StreamEvent, Error>, tafID: UUID, text: String, gen: Int,
                                  sent: String? = nil) async {
        var ended: String?
        var didBefore: [TafsCloud.DoneCall] = []
        var whyFailed: String?
        var retryAfter: Bool?
        do {
            for try await e in events {
                guard gen == accountGeneration else { return }
                switch e {
                case .session(let session, _, let run, let message, _):
                    chatStates[tafID]?.live?.session = session
                    chatStates[tafID]?.live?.run = run
                    if let sent, let message { markSent(sent, serverID: message, in: tafID) }
                case .taken:
                    // What the owner wrote while it went is read: the thread has it now.
                    await loadChat(tafID)
                case .text(let t):
                    chatStates[tafID]?.live?.text += t
                    // Writing again: the tool call it waited on is over (kiff/tafs#206 6.6), and
                    // what it thought led here.
                    chatStates[tafID]?.live?.activity = nil
                    chatStates[tafID]?.live?.thinking = ""
                case .thinking(let t):
                    chatStates[tafID]?.live?.thinking += t
                case .state(let state, let words):
                    chatStates[tafID]?.live?.state = LiveState(state: state, words: words)
                case .activity(let tool, let step, let call):
                    // The words so far are done; the answer goes on below them. Nothing is reloaded.
                    if let t = chatStates[tafID]?.live?.text, !t.isEmpty {
                        chatStates[tafID]?.live?.parts.append(.text(t))
                        chatStates[tafID]?.live?.text = ""
                    }
                    let words = step ?? tafActivityWords(tool)
                    chatStates[tafID]?.live?.activity = words
                    chatStates[tafID]?.live?.began(tool, words: words, call: call)
                case .step(let call, let status):
                    chatStates[tafID]?.live?.ended(call, LiveStep.Status(stream: status))
                case .said:
                    // A run picked back up wrote a message: the thread has it.
                    await loadChat(tafID)
                case .part:
                    // It went on after the owner answered a held call: what it did before shows
                    // with the answer it wrote then, not again here as new (the 859 test).
                    chatStates[tafID]?.live?.newPart()
                case .held(let exception, let invocation):
                    chatStates[tafID]?.live?.ended(nil, .held)
                    chatStates[tafID]?.live?.parts.append(.held(exception: exception, invocation: invocation))
                    // KIFF is read for the card, where the call was made.
                    Task {
                        await self.refresh()
                        if let call = self.heldCalls(for: tafID).first(where: { $0.kiffID == exception }) {
                            self.chatStates[tafID]?.heldKeys[exception] = Self.heldKey(call)
                        }
                    }
                case .end(let status, let stop, let done, _, let words, let retry):
                    ended = status
                    didBefore = done
                    whyFailed = words
                    retryAfter = retry
                    chatStates[tafID]?.live?.activity = nil
                    if Self.capStops.contains(stop) { chatStates[tafID]?.capped = stop }
                case .component, .broken:
                    break
                }
            }
        } catch {}
        // Stopped by the owner: Stop has cleared the answer and reloads the thread itself, and a
        // reload from a cancelled task would only fail as "cancelled".
        guard gen == accountGeneration, !Task.isCancelled else { return }
        // Nothing is at work once the stream is over, whatever comes next (kiff/tafs#206 6.6).
        chatStates[tafID]?.live?.activity = nil
        // The run is over or paused on a held call (kiff/tafs#102): KIFF is read at once, so the
        // held call shows under the answer that names it, not at the next refresh, and the
        // Card's use and the record follow what it did.
        if ended != nil { await refresh() }
        guard gen == accountGeneration else { return }
        // The run is over (or paused on a held call): the taf is no longer at work.
        if ended != nil { chatStates[tafID]?.awaiting = nil }
        if ended == "ERROR" {
            chatStates[tafID]?.ended = .failed(retry: text)
            chatStates[tafID]?.retryAsIs = false
            chatStates[tafID]?.endedRun = chatStates[tafID]?.live?.run
            chatStates[tafID]?.wentThrough = didBefore
            chatStates[tafID]?.failedWhy = whyFailed
            chatStates[tafID]?.endedRetry = retryAfter
        }
        if ended == "CANCELLED" { chatStates[tafID]?.ended = .stopped }
        // What the run didn't read, and what waited for it, is tafs cloud's to send now
        // (docs/chat.md, `hold`): reading the thread sends it, and shows what was stopped.
        // The recorded answer first, then the live one goes: no gap between them. Each held
        // call keeps its place: after what the taf wrote before it (kiff/tafs#206).
        await loadChat(tafID)
        guard gen == accountGeneration else { return }
        if let live = chatStates[tafID]?.live { anchorHeld(live, tafID: tafID) }
        chatStates[tafID]?.live = nil
    }

    /// What a taf is doing, in the owner's words: a connected tool by the title its
    /// connection gives it ("Reading List payments (charges)…"), never its name in KIFF,
    /// which ends in four letters of its grant (kiff/tafs#236, item 7).
    func tafActivityWords(_ tool: String) -> String? {
        if let title = toolTitle(tool) { return Words.Kiff.askingKiff(title: "\(title)") }
        return Self.tafActivityWords(tool)
    }

    /// A chat step's words when tafs cloud sent none: only words the app owns for it, never the tool's own name in a
    /// sentence. A connection's title for the tool, or the app's own lines for its notes and its waits; nil otherwise, and
    /// the step is left out (docs/chat.md).
    func chatStepWords(_ tool: String) -> String? {
        if let title = toolTitle(tool) { return Words.Kiff.askingKiff(title: "\(title)") }
        return Self.chatStepWords(tool)
    }

    /// The app's own words for a step by its tool alone: its notes and its waits. Nil for any other tool.
    static func chatStepWords(_ tool: String) -> String? {
        switch tool {
        case "memory": return Words.Taf.Activity.readingNotes
        case "kiff_pending": return Words.Taf.Activity.checkingWaits
        default: return nil
        }
    }

    /// A connected tool's title, as its connection gives it, by its name in KIFF.
    func toolTitle(_ name: String) -> String? {
        let title = grants.lazy.flatMap(\.request.tools).first(where: { $0.action == name })?.title
        return title?.isEmpty == false ? title : nil
    }

    /// What a taf is doing, in the owner's words, from the tool it calls (#64). Every
    /// tool that reaches the company's systems goes through KIFF.
    static func tafActivityWords(_ tool: String) -> String? {
        switch tool {
        case "memory": return Words.Taf.Activity.readingNotes
        case "kiff_pending": return Words.Taf.Activity.checkingWaits
        default:
            // The tool's own name in words, past any prefix (kiff/tafs#138, item 52).
            return Words.Work.askingKiffRun(tool: "\(KIFFMapping.toolWords(tool))")
        }
    }

    /// The composer's Send: now, or, while the taf is at work, to its run, once, with
    /// `hold` (docs/chat.md): what the run doesn't take, tafs cloud holds and sends once the
    /// taf is done; a second message joins what waits. True once the message is taken:
    /// sent, written to the run, held, or kept in the thread as not sent. False leaves it with
    /// the composer: nothing to send, no run to write to yet, or more than tafs cloud holds.
    /// `messageID`: Retry's, the id its message was first sent under; a new message gets its own.
    @discardableResult
    func submitChat(_ text: String, to tafID: UUID, files: [TafsCloud.AttachmentRef] = [], messageID: UUID? = nil) async -> Bool {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let messageID = messageID ?? UUID()
        // No internet: words wait in their chat and go once it's back (`waitForInternet`); one with files stays in the
        // composer, under the line that says why.
        if mode == .kiff, offline { return files.isEmpty && waitForInternet(text, to: tafID, messageID: messageID) }
        // A message with files goes as a message of its own, never into the run at work
        // (kiff/tafs#209): the composer sends it once the taf is done.
        if !files.isEmpty { return await deliverChat(text, to: tafID, files: files, messageID: messageID) == .sent }
        guard !text.isEmpty else { return false }
        if mode == .kiff, chatThinking(tafID) || chatSending.contains(tafID) {
            // To the run at work, which reads it at its next step (kiff/agents#102). The
            // message that starts it is still on its way: no run yet, so it stays in the composer.
            let s = chatState(tafID)
            guard let run = s.live?.run ?? s.workingRun, let c = cloudTaf(for: tafID) else { return false }
            do {
                switch try await cloud.steer(c.id, run: run, text: text, messageID: messageID) {
                case .taken(let status):
                    // Shown at once, as the run now holds it; the next reload says the same.
                    let current = chatState(tafID).steering.flatMap { $0.run == run ? $0 : nil }
                    chatStates[tafID, default: ChatState()].steering = TafsCloud.Steering(
                        run: run, status: status, untaken: (current?.untaken ?? []) + [TafsCloud.Steering.Message(text: text, at: clock())],
                        held: current?.held, notSent: current?.notSent ?? [])
                case .kept(let sent, let held):
                    // tafs cloud holds what the run didn't take, for this chat, and sends it once the taf
                    // is done; shown at once as waiting. Sent already: the new run is in the thread.
                    let current = chatState(tafID).steering
                    chatStates[tafID, default: ChatState()].steering = TafsCloud.Steering(
                        run: current?.run ?? run, status: current?.status ?? "RUNNING", untaken: current?.untaken ?? [],
                        held: held, notSent: current?.notSent ?? [])
                    if sent != nil {
                        chatStates[tafID]?.awaiting = clock()
                        await loadChat(tafID)
                    }
                }
                clearBusyUnsent(tafID)
                return true
            } catch let e as TafsCloud.CloudError where e.code == "held_full" {
                // More than tafs cloud holds: nothing is cut, and the words stay in the composer,
                // with tafs cloud's why as it says it.
                chatErrors[tafID] = e.message
                return false
            } catch let e as TafsCloud.CloudError where Self.waitsForCredits(e) != nil {
                chatErrors[tafID] = Self.waitsForCredits(e)
                chatPlanNeeded[tafID] = Self.planNeeded(e)
                return false
            } catch let e as TafsCloud.CloudError where e.code == TafsCloud.aiConsentRequired {
                // The consent's screen says why; the words stay in the composer.
                return false
            } catch let e as TafsCloud.CloudError where e.status == 429 && e.words == nil {
                keepUnsent(text, tafID, why: Self.busyWords(c.name), busy: true, messageID: TafsCloud.messageID(messageID, after: e))
                return true
            } catch {
                // Not reached: it stays in the thread as not sent, with why and Retry. The app
                // never resends it on its own.
                keepUnsent(text, tafID, why: error.localizedDescription, halted: Self.haltOf(error),
                       messageID: TafsCloud.messageID(messageID, after: error))
                return true
            }
        }
        return await deliverChat(text, to: tafID, messageID: messageID) != .notTried
    }

    /// Where the unread messages already dealt with are kept across launches, so one the
    /// owner deleted doesn't come back: their hashes, never their text. Nil keeps them in
    /// memory only (tests).
    private let remembered: UserDefaults?
    static let settledKey = "tafs.chat.settled"
    /// The most hashes kept: older runs are no longer the latest, so theirs don't show.
    static let settledKept = 500

    private func wasSettled(_ key: String, _ tafID: UUID) -> Bool {
        chatState(tafID).settled.contains(key) || (remembered?.stringArray(forKey: Self.settledKey) ?? []).contains(key)
    }

    /// Keeps a steering row's hash across launches: only when Retry, Edit or Delete took it,
    /// never when it's shown, so a restart before that brings the row back.
    private func rememberTaken(_ message: UnsentMessage) {
        guard let key = message.settle, let remembered else { return }
        let kept = (remembered.stringArray(forKey: Self.settledKey) ?? []).filter { $0 != key } + [key]
        remembered.set(Array(kept.suffix(Self.settledKept)), forKey: Self.settledKey)
    }

    /// What a run never got to, as the thread says, shown once as not sent, with why and
    /// Retry, which sends it as a new message (docs/chat.md): tafs cloud's `not_sent`, in its
    /// words; and what a run that's over lists unread, from before the app wrote with `hold`.
    /// tafs cloud sends the rest itself, so nothing here is sent on its own.
    private func settleSteering(_ tafID: UUID) {
        guard let s = chatStates[tafID]?.steering else { return }
        func key(_ m: TafsCloud.Steering.Message) -> String {
            let digest = SHA256.hash(data: Data("\(s.run)|\(m.at.timeIntervalSince1970)|\(m.text)".utf8))
            return digest.map { String(format: "%02x", $0) }.joined()
        }
        let unread = s.over ? s.untaken.map { ($0, s.status == "CANCELLED" ? Words.Chat.Steer.stoppedBeforeRead : Words.Chat.Steer.notReadBeforeEnd) } : []
        let fresh = (s.notSent.map { ($0.message, $0.why) } + unread).filter { !wasSettled(key($0.0), tafID) }
        guard !fresh.isEmpty else { return }
        // Shown: dealt with in memory only, until Retry, Edit or Delete takes it.
        chatStates[tafID, default: ChatState()].settled.formUnion(fresh.map { key($0.0) })
        for (m, why) in fresh { keepUnsent(m.text, tafID, why: why, settle: key(m)) }
    }

    /// Sends a message that didn't go through again. It stays where it was until it's
    /// sent or queued, as Setup's does.
    func retryChat(_ message: UnsentMessage, to tafID: UUID) async {
        guard !chatSending.contains(tafID), let at = chatStates[tafID]?.unsent.firstIndex(where: { $0.id == message.id }) else { return }
        chatStates[tafID]?.unsent.remove(at: at)
        let left = chatState(tafID).unsent.count
        // Not taken at all (too long to join the queue): back in its place. A send that
        // fails keeps it again itself.
        // Under the id it was sent under: a send that reached tafs cloud after all is acted on once.
        if !(await submitChat(message.text, to: tafID, messageID: message.messageID)) {
            chatStates[tafID]?.unsent.insert(message, at: min(at, chatState(tafID).unsent.count))
        } else if chatState(tafID).unsent.count > left, message.settle != nil, let i = chatStates[tafID]?.unsent.indices.last {
            // Tried and kept as not sent again: still owed, so the new row carries its hash on.
            chatStates[tafID]?.unsent[i].settle = message.settle
        } else {
            rememberTaken(message)
        }
    }

    func discardUnsentChat(_ message: UnsentMessage, from tafID: UUID) {
        chatStates[tafID]?.unsent.removeAll { $0.id == message.id }
        rememberTaken(message)
    }

    /// Takes a message that wasn't sent out of the thread, to change it in the composer
    /// (kiff/tafs#476): its words, or nil when it's gone already (sent, or taken).
    func editUnsentChat(_ message: UnsentMessage, from tafID: UUID) -> String? {
        guard chatStates[tafID]?.unsent.contains(where: { $0.id == message.id }) == true else { return nil }
        discardUnsentChat(message, from: tafID)
        return message.text
    }

    /// The stops at a cap of the run's own: it ends with no words for it.
    nonisolated static let capStops: Set<String> = ["cost_cap", "turn_cap", "max_token", "refused"]

    /// What the chat says when its latest run stopped at a cap, never "…" (the 793 retest).
    nonisolated static func capWords(_ stop: String, taf: String) -> String? {
        switch stop {
        case "cost_cap": return Words.Chat.Cap.cost(taf: taf)
        case "turn_cap": return Words.Chat.Cap.turns(taf: taf)
        // A reply cut off at its length limit, and the AI declining to go on (docs/chat.md).
        case "max_token": return Words.Chat.Stopped.outOfRoom(taf: taf)
        case "refused": return Words.Chat.Stopped.declined(taf: taf)
        default: return nil
        }
    }

    /// What a run that failed part-way says (kiff/agents#249): that it stopped, and each
    /// call that went through before it did, from the run's own record, never its words,
    /// with the amount KIFF recorded for it once its Record line is read.
    func failedWords(_ tafID: UUID, taf: String) -> String {
        Self.failedWords(taf: taf, done: chatState(tafID).wentThrough.map { c in
            let line = c.invocation.flatMap(recordEntry(forCall:))
            return (toolTitle(c.tool) ?? KIFFMapping.toolWords(c.tool), c.resource, line?.amountText)
        }, why: chatState(tafID).failedWhy)
    }

    /// `why`: tafs cloud's words for why it stopped, said as they are; what went through
    /// still follows, from the run's own record.
    nonisolated static func failedWords(taf: String, done: [(words: String, resource: String?, amount: String?)], why: String? = nil) -> String {
        let calls = done.map { c in
            let on = c.resource.map { "\(c.words) on \($0)" } ?? c.words
            return c.amount.map { "\(on), \($0)" } ?? on
        }
        if let why {
            return done.isEmpty ? why : Words.Chat.Failed.withWords(words: why.trimmingCharacters(in: .whitespacesAndNewlines), calls: calls.joined(separator: "; "))
        }
        guard !done.isEmpty else { return Words.Work.stoppedPartWayBeforeFinished(taf: "\(taf)") }
        let list = calls.joined(separator: "; ")
        return calls.count == 1 ? Words.Chat.Failed.after(taf: "\(taf)", calls: list) : Words.Chat.Failed.afterSeveral(taf: "\(taf)", calls: list)
    }

    /// The owner approved a held call after its run had ended (tafs cloud answered `run_ended`): nothing ran. The chat says so, in tafs
    /// cloud's words, with Retry on the owner's last message (the same line as a run that failed part-way), and so does the screen
    /// they answered on. Without a message to send again, only the words.
    func runEndedAfterApproval(_ tafID: UUID, words: String?) {
        guard let words, !words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        lastError = words
        guard let text = chats[tafID]?.last(where: { $0.from == .owner })?.text, !text.isEmpty else { return }
        chatStates[tafID, default: ChatState()].awaiting = nil
        chatStates[tafID]?.ended = .failed(retry: text)
        chatStates[tafID]?.retryAsIs = true
        chatStates[tafID]?.endedRun = nil
        chatStates[tafID]?.wentThrough = []
        chatStates[tafID]?.failedWhy = words
    }

    /// A switch stopped tasks that waited on the owner's answer (tafs cloud's `stopped`): the chat says so, in tafs cloud's words, with Retry
    /// on the owner's last message of a stopped session (one tap, never by itself). A switch that stopped nothing waiting says nothing.
    func switchStopped(_ tafID: UUID, _ sw: TafsCloud.Switching) {
        guard !sw.stopped.isEmpty, let words = sw.stoppedWords, !words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        lastError = words
        let sessions = Set(sw.stopped.map(\.session))
        let owner = (chats[tafID] ?? []).filter { $0.from == .owner }
        // Only a message of a stopped session: with none loaded, the words alone, never another session's message (a message that
        // already ran must not be sent twice).
        guard let text = owner.last(where: { sessions.contains($0.session) })?.text, !text.isEmpty else { return }
        chatStates[tafID, default: ChatState()].awaiting = nil
        chatStates[tafID]?.ended = .failed(retry: text)
        chatStates[tafID]?.retryAsIs = true
        chatStates[tafID]?.endedRun = nil
        chatStates[tafID]?.wentThrough = []
        chatStates[tafID]?.failedWhy = words
    }

    /// The words of the button under a failed run's line, or none: no button. A run that failed on its own offers it only
    /// when tafs cloud's thread says sending its message again is safe (`failed.retry`, for that run: nothing it did
    /// acted), in tafs cloud's words, so a run that acted part-way is never done twice with one tap. As Android's
    /// `failedRetry`.
    func chatRetryLabel(_ tafID: UUID) -> String? {
        let state = chatState(tafID)
        guard case .failed? = state.ended else { return nil }
        if state.retryAsIs { return Words.Chat.retry }
        // The stream's own word first: false is no Try again, whatever the thread said before.
        if state.endedRetry == false { return nil }
        guard let failed = state.runFailed, failed.retry, state.endedRun == nil || state.endedRun == failed.run else { return nil }
        return failed.retryLabel ?? Words.Chat.retry
    }

    /// Retry on a run that failed: its message is sent again, only where `chatRetryLabel` offers it.
    func retryChatRun(_ tafID: UUID) async {
        guard chatRetryLabel(tafID) != nil, case .failed(let text) = chatStates[tafID]?.ended else { return }
        chatStates[tafID]?.ended = nil
        chatStates[tafID]?.endedRun = nil
        await submitChat(text, to: tafID)
    }

    /// Stop, while the taf works on its chat: its current run is cancelled.
    func stopChat(_ tafID: UUID) async {
        guard mode == .kiff, let c = cloudTaf(for: tafID) else { return }
        let s = chatState(tafID)
        guard let session = s.live?.session ?? s.working ?? chats[tafID]?.last(where: { $0.session != "pending" })?.session else { return }
        chatStates[tafID, default: ChatState()].awaiting = nil
        do {
            try await cloud.stop(c.id, session: session)
            // Stopped at once, as the owner sees it (the 755 retest): the answer being written
            // goes, and the chat is ready for the next message. The run itself ends at its
            // next step, and nothing it would have done after that is done.
            chatStates[tafID]?.ended = .stopped
            chatStates[tafID]?.stopped = session
            chatStreams[tafID]?.cancel()
            chatStreams[tafID] = nil
            chatStates[tafID]?.live = nil
        } catch {
            chatErrors[tafID] = Words.Work.didNotStop(why: error.localizedDescription)
        }
        await loadChat(tafID)
    }

    /// One thing in a taf's chat, in the order it happened (#64): a message, a call KIFF
    /// holds for the owner, a held call's outcome from the record, or the taf's words as
    /// they stream.
    enum ChatItem: Identifiable, Equatable {
        case message(TafsCloud.ChatMessage)
        case held(HeldCall)
        case outcome(RecordEntry)
        /// Words of the answer streaming now (kiff/tafs#206), by their place in it.
        case streaming(id: String, TafsCloud.ChatMessage)
        /// Someone wrote through a door (docs/doors.md), at its time among the messages: the
        /// owner answers it there.
        case knock(TafsCloud.Knock)
        /// A setting the taf hands to Coach (kiff/tafs#476, gap 15), at its time.
        case askCoach(TafsCloud.AskCoachCard)
        /// A run that read page after page of one list asks whether to read on (the loop card), at its time.
        case loopCard(TafsCloud.LoopCard)
        /// The taf's own question to the person its run acts for (`ask_owner`), at its time, where the run waits.
        case question(TafsCloud.TafQuestionCard)
        /// What a run no person's chat started found (an app's event, its timetable, Run now), at the run's start: one card,
        /// replaced in place by its id as the run goes on.
        case result(TafsCloud.RunResult)
        /// A question of this taf's that ran out in the last week (docs/api.md, "A question that ran out"), at the time it ran out:
        /// nothing was done, with Do it now or Leave it. Drawn in its taf's chat, never in Needs you, and counted in no number.
        case ranOut(RanOut)
        var id: String {
            switch self {
            case .message(let m): return "m|" + m.id
            // A held call and what became of it are one row, which changes in place
            // (kiff/tafs#206): the card, then "Refused by you · …".
            case .held(let h): return "k|" + AppModel.heldKey(h)
            case .outcome(let e): return "k|" + e.id.uuidString
            case .streaming(let id, _): return id
            case .knock(let k): return "d|" + k.id
            case .askCoach(let c): return "a|" + c.id
            case .loopCard(let c): return "l|" + c.id
            case .question(let c): return "q|" + c.id
            case .result(let r): return "r|" + r.id
            case .ranOut(let r): return "o|" + r.id
            }
        }
        var at: Date {
            switch self {
            case .message(let m): return m.at
            case .held(let h): return h.heldAt
            // When the owner answered it: after the taf's "waiting for your approval" and before
            // what it did next, so the chat reads in the order it happened (the 755 retest).
            // Without the answer's time, where its held card was: when the call was made.
            case .outcome(let e): return e.answer?.at ?? e.madeAt ?? e.at
            case .streaming(_, let m): return m.at
            case .knock(let k): return k.at
            case .askCoach(let c): return c.at
            case .loopCard(let c): return c.at
            case .question(let c): return c.at
            case .result(let r): return r.at
            case .ranOut(let r): return r.ranOut
            }
        }
    }

    /// A held call's key in the chat: the id KIFF's record gives the call (its proposal's),
    /// which the owner's answer and KIFF's outcome are filed under too.
    nonisolated static func heldKey(_ h: HeldCall) -> String {
        ((h.proposalID ?? h.kiffID).map(KIFFMapping.recordID) ?? h.id).uuidString
    }

    /// A taf's chat as one timeline: its messages, the calls KIFF holds for the owner
    /// where they were held, and what became of earlier held calls (approved, refused)
    /// since the thread's first message, each as one line. A held call stays where the
    /// taf made it (kiff/tafs#206): after the words it wrote before it, never by clock
    /// alone. The answer streaming now comes last, in the order it came.
    /// The taf's question a typed line answers: walking back from the input past the person's own lines (sent, pending or failed),
    /// the first thing the taf drew, where it's its question still waiting and the thread named its run. A message, card or held
    /// call of the taf's after it, an answered one, or one with no run, is none, and the line goes as any.
    nonisolated static func openQuestionAbove(_ items: [ChatItem]) -> TafsCloud.ChatAnswers? {
        let tafs = items.last { item in
            if case .message(let m) = item, m.from == .owner { return false }
            return true
        }
        guard case .question(let card)? = tafs, card.answered == nil, !card.run.isEmpty else { return nil }
        return TafsCloud.ChatAnswers(run: card.run, card: card.id)
    }

    func chatItems(_ tafID: UUID) -> [ChatItem] {
        let messages = chats[tafID] ?? []
        let held = heldCalls(for: tafID)
        var items = messages.map(ChatItem.message) + held.map(ChatItem.held)
        // A door's knocks sit at their own times, so a reply newer than a knock comes after it.
        if mode == .kiff, !doorsOffered.isEmpty { items += (chatKnocks[tafID] ?? []).map(ChatItem.knock) }
        // The settings it handed to Coach, each at its time (kiff/tafs#476, gap 15).
        if mode == .kiff { items += (chatStates[tafID]?.askCoach ?? []).map(ChatItem.askCoach) }
        // A run asking whether to read on, at its time, where it waits.
        if mode == .kiff { items += (chatStates[tafID]?.loopCards ?? []).map(ChatItem.loopCard) }
        // The taf's own questions, each at its time, where its run waits for the person.
        if mode == .kiff { items += (chatStates[tafID]?.questions ?? []).map(ChatItem.question) }
        // What runs no person's chat started found, each at its run's start; a done run with nothing to show has no card.
        if mode == .kiff {
            items += (chatStates[tafID]?.results ?? []).filter { TafsCloud.ResultCard($0) != nil }.map(ChatItem.result)
        }
        // Its questions that ran out, each at the time it ran out: in its own chat alone, by tafs cloud's id for it.
        if mode == .kiff, let cloud = cloudTaf(for: tafID)?.id {
            items += ranOut.filter { $0.taf.id == cloud }.map(ChatItem.ranOut)
        }
        if let first = messages.first?.at {
            // What became of a call the owner approved shows too, done or not (kiff/tafs#115).
            items += entries(for: tafID).filter {
                ($0.kind == .approved || $0.kind == .refused || ($0.ownerApproved == true && [.notDone, .sending, .unknown].contains($0.kind))) && $0.at >= first
            }.map(ChatItem.outcome)
        }
        let state = chatState(tafID)
        let live = state.live
        // The held calls of the answer streaming now are placed in it, not here.
        let streamingKeys = Set((live?.parts ?? []).compactMap { part -> String? in
            guard case .held(let exception, _) = part else { return nil }
            return held.first { $0.kiffID == exception }.map(Self.heldKey) ?? state.heldKeys[exception]
        })
        if !streamingKeys.isEmpty {
            items.removeAll { if case .held(let h) = $0 { return streamingKeys.contains(Self.heldKey(h)) }; if case .outcome(let e) = $0 { return streamingKeys.contains(e.id.uuidString) }; return false }
        }
        var timeline = Self.placed(items.enumerated().sorted { a, b in
            a.element.at != b.element.at ? a.element.at < b.element.at : a.offset < b.offset
        }.map(\.element), anchors: state.anchors)
        if let live { timeline += streamingItems(live, held: held, tafID: tafID) }
        // Each once, by id: the same message twice in a thread shows once.
        var seen = Set<String>()
        timeline = timeline.filter { seen.insert($0.id).inserted }
        var shown = Self.withheldUntilWords(Self.heldAfterItsWords(timeline), now: clock())
        if let failed = runFailedLine(state, tafID: tafID, after: shown) { shown.append(failed) }
        else if let ended = runEndedLine(state, tafID: tafID, after: shown) { shown.append(ended) }
        return shown
    }

    /// A run that ended without an answer: tafs cloud's words (the thread's `failed`), as the taf's last line, after
    /// everything else, held cards and their places included (docs/chat.md). As Android's `chatItems`:
    /// - one refused line per run: a run followed live here already ended with its own, with Retry (`ended`), so the
    ///   thread's line for that run isn't added; another run's still is. A stream that named no run is taken as this one;
    /// - none while an answer streams, or while a new message is being sent (the old failure isn't its answer);
    /// - a chat with nothing in it (a new chat) had no run here to fail.
    /// Its `at` is the run's own place, a moment after the thread's last message, so its id stays the same as items come.
    private func runFailedLine(_ state: ChatState, tafID: UUID, after shown: [ChatItem]) -> ChatItem? {
        guard let failed = state.runFailed, state.live == nil, !chatSending.contains(tafID),
              let last = (chats[tafID] ?? []).map(\.at).max() ?? shown.map(\.at).max() else { return nil }
        if case .failed? = state.ended, state.endedRun == nil || state.endedRun == failed.run { return nil }
        return .message(TafsCloud.ChatMessage(at: last.addingTimeInterval(0.001), from: .taf, text: failed.words,
                                              session: "failed|" + failed.run))
    }

    /// A run that finished with no answer while a call wasn't sent or its outcome isn't known: tafs cloud's words (the
    /// thread's `ended`), as the taf's last line (docs/chat.md). Not while the thread serves `failed`, the taf is at work, an
    /// answer streams or a message is being sent, and never in a chat with nothing in it.
    private func runEndedLine(_ state: ChatState, tafID: UUID, after shown: [ChatItem]) -> ChatItem? {
        guard let ended = state.runEnded, state.runFailed == nil, state.working == nil, state.live == nil,
              !chatSending.contains(tafID),
              let last = (chats[tafID] ?? []).map(\.at).max() ?? shown.map(\.at).max() else { return nil }
        return .message(TafsCloud.ChatMessage(at: last.addingTimeInterval(0.001), from: .taf, text: ended.words,
                                              session: "ended|" + ended.run))
    }

    /// How long a held call's card waits in the chat for the taf's words that explain it (the
    /// 793 retest): KIFF's list brought the card at once, under the owner's message with no
    /// words, and the words came about 30 s later. Needs you and the alert show it at once.
    nonisolated static let heldWaitsForWords: TimeInterval = 45

    /// The chat without the held calls still waiting for the taf's words: one made after the
    /// owner's last message, while the taf has written nothing since that message, for at
    /// most `wait` after it was held. Then it shows, words or not.
    nonisolated static func withheldUntilWords(_ items: [ChatItem], now: Date, wait: TimeInterval = heldWaitsForWords) -> [ChatItem] {
        guard let owner = items.lastIndex(where: { if case .message(let m) = $0 { return m.from == .owner }; return false }) else { return items }
        let said = items[(owner + 1)...].contains { item in
            switch item {
            case .message(let m): return m.from == .taf && m.kind != .kickoff
            case .streaming: return true
            default: return false
            }
        }
        guard !said else { return items }
        return items.enumerated().filter { i, item in
            guard i > owner, case .held(let call) = item else { return true }
            return now.timeIntervalSince(call.heldAt) >= wait
        }.map(\.element)
    }

    /// A held call's card comes after the taf's words that ask for it (the 789 retest): the
    /// call is held before the taf writes "waiting for your approval", so by time alone the card
    /// sat right under the owner's message, above the words that explain it. It moves past
    /// that turn's words only, those in the session of the words right after it. An answered
    /// one already goes by when it was answered.
    nonisolated static func heldAfterItsWords(_ items: [ChatItem]) -> [ChatItem] {
        func isCard(_ item: ChatItem) -> Bool {
            switch item {
            case .held: return true
            case .outcome(let e): return e.answer?.at == nil
            default: return false
            }
        }
        /// The session of the taf's words, nil for anything else.
        func tafWords(_ item: ChatItem) -> String? {
            switch item {
            case .message(let m): return m.from == .taf && m.kind != .kickoff ? m.session : nil
            case .streaming(_, let m): return m.session
            default: return nil
            }
        }
        var out = items
        var i = 0
        while i < out.count {
            guard isCard(out[i]) else { i += 1; continue }
            // Only past the words of the turn right after it: another run's (a scheduled
            // one's) words, in another session, stay below the card.
            let session = i + 1 < out.count ? tafWords(out[i + 1]) : nil
            var j = i
            while j + 1 < out.count, let next = tafWords(out[j + 1]), next == session {
                out.swapAt(j, j + 1)
                j += 1
            }
            i = j + 1
        }
        return out
    }

    /// Moves each held call, and what became of it, to just after the item it was made
    /// after, when that item is in the chat; the rest keep their place by time.
    nonisolated static func placed(_ items: [ChatItem], anchors: [String: String]) -> [ChatItem] {
        guard !anchors.isEmpty else { return items }
        func key(_ item: ChatItem) -> String? {
            switch item {
            case .held(let h): return heldKey(h)
            // An answered call goes where it was answered, by time, not where it was held.
            case .outcome(let e): return e.answer?.at == nil ? e.id.uuidString : nil
            default: return nil
            }
        }
        let present = Set(items.map(\.id))
        let moving = items.filter { key($0).flatMap { anchors[$0] }.map(present.contains) ?? false }
        guard !moving.isEmpty else { return items }
        let movingIDs = Set(moving.map(\.id))
        var out: [ChatItem] = []
        for item in items where !movingIDs.contains(item.id) {
            out.append(item)
            // Each held call made after this item, in the order they were made.
            var after = item.id
            for m in moving where key(m).flatMap({ anchors[$0] }) == after {
                out.append(m)
                after = m.id
            }
        }
        return out
    }

    /// Whether words of the answer streaming now are in the thread already (kiff/tafs#214,
    /// item 9). A reload while it streams (the taf read what the owner wrote meanwhile, or
    /// Setup's thread after a tool call) brings the turns recorded so far, and the live copy
    /// would show the same words twice. The recorded message wins: it's the one that stays.
    /// Only the live session's messages from about when it started count (two minutes for
    /// the device's clock against tafs cloud's), so an earlier answer with the same words
    /// doesn't hide this one.
    nonisolated static func alreadyRecorded(_ words: String, session: String?, started: Date,
                                            in messages: [TafsCloud.ChatMessage]) -> Bool {
        let w = words.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let session, !w.isEmpty else { return false }
        let since = started.addingTimeInterval(-120)
        // A recorded turn can hold more than the live words: its message grows as it's written.
        return messages.contains {
            $0.from == .taf && $0.session == session && $0.at >= since
                && $0.text.trimmingCharacters(in: .whitespacesAndNewlines).hasPrefix(w)
        }
    }

    /// The answer streaming now as chat items, in the order it came: its words up to each
    /// tool call, each held call's card where it was made, and the words being written.
    /// Words the thread already holds show there, once.
    private func streamingItems(_ live: LiveAnswer, held: [HeldCall], tafID: UUID) -> [ChatItem] {
        let run = live.run ?? "live"
        let recorded = chats[tafID] ?? []
        var out: [ChatItem] = []
        var n = 0
        func words(_ t: String) {
            defer { n += 1 }
            if Self.alreadyRecorded(t, session: live.session, started: live.started, in: recorded) { return }
            out.append(.streaming(id: "s|\(run)|\(n)", TafsCloud.ChatMessage(at: live.started, from: .taf, text: t, session: live.session ?? "live")))
        }
        for part in live.parts {
            switch part {
            case .text(let t): words(t)
            case .held(let exception, _):
                let call = held.first { $0.kiffID == exception }
                guard let key = call.map(Self.heldKey) ?? chatState(tafID).heldKeys[exception] else { continue }
                if let answered = entries(for: tafID).first(where: { $0.id.uuidString == key && $0.kind != .held }) {
                    out.append(.outcome(answered))
                } else if let call {
                    out.append(.held(call))
                }
            }
        }
        if !live.text.isEmpty { words(live.text) }
        return out
    }

    /// Once a streamed answer is recorded: notes where each of its held calls was made,
    /// after the recorded words that came before it, or after the owner's message when
    /// it came first (kiff/tafs#206). The answer's words are the session's taf messages
    /// after the owner's last, in order.
    private func anchorHeld(_ live: LiveAnswer, tafID: UUID) {
        guard live.parts.contains(where: { if case .held = $0 { return true }; return false }) else { return }
        let messages = (chats[tafID] ?? []).filter { $0.session == live.session }
        let lastOwner = messages.lastIndex { $0.from == .owner }
        let answer = messages[(lastOwner.map { $0 + 1 } ?? 0)...].filter { $0.from == .taf }
        var before: String? = lastOwner.map { "m|" + messages[$0].id }
        var said = 0
        let held = heldCalls(for: tafID)
        for part in live.parts {
            switch part {
            case .text:
                if said < answer.count { before = "m|" + answer[answer.startIndex + said].id }
                said += 1
            case .held(let exception, _):
                let key = held.first { $0.kiffID == exception }.map(Self.heldKey) ?? chatState(tafID).heldKeys[exception]
                guard let key, let before else { continue }
                chatStates[tafID]?.anchors[key] = before
            }
        }
    }

    /// The owner's answer to a loop card ("Still reading": Read on or Stop here), as Android's `answerTafCard`: the option's
    /// value goes to the taf's own route (`POST /v1/tafs/{id}/components/{component}/answer`) with the card's chat, and the run
    /// that waited on it goes on and is followed to its end. A card that doesn't wait any more (409) is read again.
    func answerLoopCard(_ tafID: UUID, card: TafsCloud.LoopCard, value: String) async {
        guard mode == .kiff, card.answered == nil, card.options.contains(where: { $0.value == value }),
              !chatState(tafID).loopTaken.contains(card.id), let c = cloudTaf(for: tafID) else { return }
        let gen = accountGeneration
        chatStates[tafID, default: ChatState()].loopTaken.insert(card.id)
        chatErrors[tafID] = nil
        do {
            let r = try await cloud.answerCard(c.id, component: card.id, answer: .text(value), session: card.session.isEmpty ? nil : card.session)
            guard gen == accountGeneration else { return }
            // The taf is at work again: it reads as thinking until its run is followed, and the run's end reads the thread again.
            chatStates[tafID]?.awaiting = clock()
            chatStates[tafID]?.ended = nil
            await loadChat(tafID)
            // The run paused on the card and goes on now: its stream is followed again, even if it was followed before the pause.
            resumedRuns.remove(r.run)
            await resumeChat(tafID)
        } catch let e as TafsCloud.CloudError where e.status == 409 {
            guard gen == accountGeneration else { return }
            chatStates[tafID]?.loopTaken.remove(card.id)
            await loadChat(tafID)
        } catch {
            guard gen == accountGeneration else { return }
            chatStates[tafID]?.loopTaken.remove(card.id)
            chatErrors[tafID] = Words.Common.didntGoThrough(what: card.title.isEmpty ? card.text : card.title, why: error.localizedDescription)
        }
    }

    /// A choice on a taf's question (`ask_owner`, docs/chat.md › A taf's question), as Android's: the option's value goes to the
    /// taf's own card route (`POST /v1/tafs/{id}/components/{component}/answer`) with the question's own chat, which
    /// kiff/agents requires (409 `other_session` from any other), and the run that waited goes on and is followed. A question
    /// with no choices is answered by a message typed in its chat instead. A card that doesn't wait any more (409) is read again.
    func answerTafQuestion(_ tafID: UUID, card: TafsCloud.TafQuestionCard, value: String) async {
        guard mode == .kiff, card.answered == nil, card.options.contains(where: { $0.value == value }),
              !chatState(tafID).questionTaken.contains(card.id), let c = cloudTaf(for: tafID) else { return }
        let gen = accountGeneration
        chatStates[tafID, default: ChatState()].questionTaken.insert(card.id)
        chatErrors[tafID] = nil
        do {
            let r = try await cloud.answerCard(c.id, component: card.id, answer: .text(value), session: card.session.isEmpty ? nil : card.session)
            guard gen == accountGeneration else { return }
            chatStates[tafID]?.awaiting = clock()
            chatStates[tafID]?.ended = nil
            await loadChat(tafID)
            resumedRuns.remove(r.run)
            await resumeChat(tafID)
        } catch let e as TafsCloud.CloudError where e.status == 409 {
            guard gen == accountGeneration else { return }
            chatStates[tafID]?.questionTaken.remove(card.id)
            await loadChat(tafID)
        } catch {
            guard gen == accountGeneration else { return }
            chatStates[tafID]?.questionTaken.remove(card.id)
            chatErrors[tafID] = Words.Common.didntGoThrough(what: card.text, why: error.localizedDescription)
        }
    }

    /// The held call waiting for the owner in a taf's chat: the latest.
    func chatWaiting(_ tafID: UUID) -> HeldCall? {
        heldCalls(for: tafID).max { $0.heldAt < $1.heldAt }
    }

    /// Following a run to its end (docs/chat.md, "A run Android follows to its end"; Android 1.22). With no stream open,
    /// the thread is read while the taf is at work or owes an answer: every 2.5 s for the first minute, 5 s to the third,
    /// 10 s to the sixth, then 15 s, for about 31 minutes (`chatFollowLimit`), each wait up to a fifth shorter. With a stream
    /// open, the thread is still read every 30 s (`chatStreamCheck`), since a stream can stay quiet long after its run ended.
    /// Tests shorten them all (`chatFollowScale`, `chatFollowLimit`, `chatStreamCheck`, `chatIdleTick`).
    var chatFollowScale: Double = 1
    var chatFollowLimit: TimeInterval = 31 * 60
    var chatStreamCheck: UInt64 = 30_000_000_000
    /// How often the loop looks again while nothing is followed: no read, only whether a run is now at work.
    var chatIdleTick: UInt64 = 4_000_000_000

    /// Loads a taf's thread, then follows its runs to their end: reads that slow down over time while the taf is at work
    /// with no stream, a check every 30 s while a stream is open (dropping a live answer that outlived its run), and a
    /// stream picked back up for a run at work that nothing here follows. Starts again when the owner sends another
    /// message. Ends when the task is cancelled (the view goes away). On iOS nothing runs while the app is in the
    /// background (it's suspended), and coming back reads the thread at once (`TafChatView`).
    func followChat(_ tafID: UUID) async {
        await loadChat(tafID)
        await resumeChat(tafID)
        var since: Date?
        var lastOwner: String?
        while !Task.isCancelled {
            if chatState(tafID).live != nil {
                since = nil
                try? await Task.sleep(nanoseconds: PollPace.jittered(chatStreamCheck))
                if Task.isCancelled { return }
                guard mode == .kiff, chatState(tafID).live != nil else { continue }
                await loadChat(tafID)
                dropStaleLive(tafID)
                continue
            }
            await resumeChat(tafID)
            if chatState(tafID).live != nil { continue }
            let mine = chats[tafID]?.last(where: { $0.from == .owner })?.id
            if mine != lastOwner { lastOwner = mine; since = nil }
            // A message the run holds unread is answered later: the chat is read for as long as it waits.
            let steered = chatState(tafID).steering?.waits == true
            guard mode == .kiff, awaitingReply(tafID) || chatThinking(tafID) || resultToCome(tafID) || steered else {
                since = nil
                try? await Task.sleep(nanoseconds: chatIdleTick)
                continue
            }
            let start = since ?? clock()
            since = start
            let elapsed = clock().timeIntervalSince(start)
            // Bounded, a message the run holds too: 31 minutes from when it's followed, then nothing more is read until the
            // chat is opened again, which reads it at once and starts over (docs/scale.md).
            guard elapsed < chatFollowLimit else {
                try? await Task.sleep(nanoseconds: chatIdleTick)
                continue
            }
            try? await Task.sleep(nanoseconds: PollPace.jittered(PollPace.followDelay(after: elapsed, scale: chatFollowScale)))
            if Task.isCancelled { return }
            await loadChat(tafID)
        }
    }

    /// A run's result is still to come in this chat (working, or waiting): its thread is read again, as for an answer, until
    /// the run is done or stopped, or the follow's limit.
    func resultToCome(_ tafID: UUID) -> Bool {
        chatState(tafID).results.contains(where: \.toCome)
    }

    /// A live answer whose run tafs cloud no longer says is at work, standing for more than 15 s: its stream went quiet
    /// without an end. It goes, so "…" and Stop go and the thread shows what the run wrote, and the quiet stream is closed
    /// so the next run is followed again (Android's `STREAM_CHECK_MS`).
    func dropStaleLive(_ tafID: UUID) {
        let s = chatState(tafID)
        guard let live = s.live else { return }
        let working = s.working.flatMap { $0 == s.stopped ? nil : $0 }
        guard working == nil, clock().timeIntervalSince(live.started) > 15 else { return }
        chatStreams[tafID]?.cancel()
        chatStreams[tafID] = nil
        chatStates[tafID]?.live = nil
    }

    /// Picks back up a run of the person's that tafs cloud says is at work while nothing here
    /// follows it (kiff/tafs#285): they left the chat, or the app, and came back. Its steps
    /// show as they happen and its end reloads the thread, as a message's stream does. Once
    /// per run: one whose stream can't open is left to the reloads.
    func resumeChat(_ tafID: UUID) async {
        let s = chatState(tafID)
        guard mode == .kiff, trialChats[tafID] == nil, s.live == nil, !chatSending.contains(tafID),
              let run = s.workingRun, let session = s.working, session != s.stopped,
              resumedRuns.insert(run).inserted, let c = cloudTaf(for: tafID) else { return }
        let gen = accountGeneration
        let asked = chats[tafID]?.last(where: { $0.from == .owner })
        let events: AsyncThrowingStream<TafsCloud.StreamEvent, Error>
        do {
            if let resumeOpener { events = try await resumeOpener(c.id, run) } else { events = try await cloud.resumeRun(c.id, run: run) }
        } catch {
            return
        }
        guard gen == accountGeneration, chatState(tafID).live == nil else { return }
        var live = LiveAnswer(started: asked?.at ?? clock())
        live.run = run
        live.session = session
        chatStates[tafID, default: ChatState()].live = live
        chatStreams[tafID] = Task { await self.followChatStream(events, tafID: tafID, text: asked?.text ?? "", gen: gen) }
    }

    /// The runs picked back up here, each once.
    private var resumedRuns: Set<String> = []
    /// Opens a run's stream again: tafs cloud's, unless a test gives its own.
    var resumeOpener: ((String, String) async throws -> AsyncThrowingStream<TafsCloud.StreamEvent, Error>)?

    /// True while the taf hasn't answered the owner's last message yet.
    func awaitingReply(_ tafID: UUID) -> Bool {
        chats[tafID]?.last?.from == .owner
    }

    // MARK: Reporting an answer

    /// How a report went: kept, kept before, or not sent with why.
    enum ReportOutcome: Equatable { case sent, already, failed(String) }

    /// The answers reported in the UI test's sample, by id: a second report says it was reported already.
    private var sampleReports: Set<String> = []

    /// Whether `message` is an answer the person can report (kiff/tafs#421): Coach's or a
    /// taf's, never their own, and one tafs cloud has an id for (not one still streaming).
    /// The sample's canned answers aren't reported, except in the UI test's run.
    func canReport(_ message: TafsCloud.ChatMessage) -> Bool {
        guard message.from == .taf, message.kind == .message, !message.text.isEmpty else { return false }
        if mode == .sample { return Screenshots.enabled }
        return mode == .kiff && message.serverID != nil
    }

    /// Reports an answer from the chat `chatID` shows (a taf's, or a trial's), or Coach's
    /// when it's nil, to tafs cloud with its chat's session, so a person at KIFF reads it.
    func reportAnswer(_ message: TafsCloud.ChatMessage, in chatID: UUID?, reason: TafsCloud.ReportReason, note: String) async -> ReportOutcome {
        let note = note.trimmingCharacters(in: .whitespacesAndNewlines)
        if mode == .sample {
            return sampleReports.insert(message.id).inserted ? .sent : .already
        }
        let taf = chatID == nil ? setupTaf : cloudTaf(for: chatID!)
        guard mode == .kiff, let taf, let id = message.serverID else { return .failed(Words.Report.cantFromHere) }
        let gen = accountGeneration
        do {
            let report = try await cloud.reportAnswer(taf.id, message: id, reason: reason, note: note.isEmpty ? nil : note, session: message.session)
            guard gen == accountGeneration else { return .failed(Words.Common.youSignedOut) }
            return report.new ? .sent : .already
        } catch let e as TafsCloud.CloudError where e.words != nil {
            return .failed(e.words!)
        } catch let e as TafsCloud.CloudError where e.status == 404 {
            return .failed(Words.NeedsYou.answerGone)
        } catch {
            // tafs cloud's own wording is for developers: the app says it in its words.
            return .failed(Words.Kiff.didNotReachKiffTry)
        }
    }

    // MARK: The Record across the person's tafs (docs/ios-app.md › The Record)

    /// Whether this person sees every taf's Record (oversees or manages each), which the
    /// receipts export needs; tafs cloud still decides (403).
    var seesEveryTaf: Bool {
        guard mode == .kiff else { return false }
        let onCloud = tafs.filter { cloudTaf(for: $0.id) != nil }
        return !onCloud.isEmpty && onCloud.allSatisfy { taf in
            kiffAgent(for: taf.id).flatMap { access[$0] }.map { $0.oversee || $0.manage } ?? false
        }
    }

    /// The app's taf for tafs cloud's id, when the person has it on Home.
    func tafID(cloudID: String) -> UUID? {
        cloudTafs.first { $0.value.id == cloudID }.flatMap { holderIDs[$0.key] }.flatMap { id in tafs.contains { $0.id == id } ? id : nil }
    }

    /// The search box's words, read once from tafs cloud; the app's own stand in until they come.
    func loadRecordHint() async {
        guard mode == .kiff, recordHint == nil else { return }
        let gen = accountGeneration
        guard let hint = try? await cloud.searchRecord("", limit: 1).hint, gen == accountGeneration else { return }
        if !hint.trimmingCharacters(in: .whitespaces).isEmpty { recordHint = hint }
    }

    /// The search waiting for the person to stop typing (`recordQueryTyped`).
    private var recordTyping: Task<Void, Never>?
    /// How long the Record waits after the last key before it searches what's typed.
    var recordTypingPause: UInt64 = 400_000_000

    /// The Record's box as the person types: what's typed is searched `recordTypingPause` after
    /// the last key, so a word typed letter by letter is one search, not one a letter. Each key
    /// starts the wait again. Words already searched (or being searched) aren't searched again,
    /// and an emptied box shows the Record at once.
    func recordQueryTyped(_ q: String) {
        recordTyping?.cancel(); recordTyping = nil
        let asked = q.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !asked.isEmpty else { recordSearch = nil; return }
        let pause = recordTypingPause
        recordTyping = Task { [weak self] in
            do { try await Task.sleep(nanoseconds: pause) } catch { return }
            guard let self, !Task.isCancelled, self.recordSearch?.q != asked else { return }
            self.recordTyping = nil
            await self.searchRecord(asked)
        }
    }

    /// The box's Search key: what's typed, at once, and no wait left to search it again.
    func recordQuerySubmitted(_ q: String) async {
        recordTyping?.cancel(); recordTyping = nil
        await searchRecord(q)
    }

    /// Searches the Record across the person's tafs (`GET /v1/record?q=`). A blank `q` clears the
    /// search and shows the Record as before. `more` reads the next page of the same search; a
    /// cursor tafs cloud refuses (409, a call made since) searches again from the top.
    func searchRecord(_ q: String, more: Bool = false) async {
        guard mode == .kiff else { return }
        let asked = q.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !asked.isEmpty else { recordSearch = nil; return }
        let current = recordSearch?.q == asked ? recordSearch : nil
        if more, current == nil || current?.loading == true || current?.nextCursor == nil { return }
        var started = more ? current! : RecordSearch(q: asked)
        started.loading = true; started.error = nil
        recordSearch = started
        let gen = accountGeneration
        do {
            let page = try await cloud.searchRecord(asked, cursor: more ? current?.nextCursor : nil)
            guard gen == accountGeneration, var now = recordSearch, now.q == asked else { return }
            now.pages = (more ? now.pages : []) + [page]
            now.loading = false
            recordSearch = now
            if !page.hint.trimmingCharacters(in: .whitespaces).isEmpty { recordHint = page.hint }
        } catch {
            guard gen == accountGeneration else { return }
            if more, (error as? TafsCloud.CloudError)?.status == 409 { await searchRecord(asked); return }
            guard var now = recordSearch, now.q == asked else { return }
            now.loading = false; now.error = error.localizedDescription
            recordSearch = now
        }
    }

    /// Opens one case from the Record: every call about `about`, oldest first, and the step that
    /// didn't go through.
    func openRecordCase(_ about: String) async {
        guard mode == .kiff, !about.trimmingCharacters(in: .whitespaces).isEmpty else { return }
        let gen = accountGeneration
        recordCase = TafsCloud.RecordCase(about: about); recordCaseError = nil
        do {
            let read = try await cloud.recordCase(about)
            if gen == accountGeneration, recordCase?.about == about { recordCase = read }
        } catch {
            if gen == accountGeneration, recordCase?.about == about { recordCaseError = error.localizedDescription }
        }
    }

    func closeRecordCase() { recordCase = nil; recordCaseError = nil }

    /// Where an export of receipts writes its two files: removed with the opened files, so
    /// nothing of the account stays on the phone after them, and replaced at each export.
    static var receiptFiles: URL { exportedFiles.appendingPathComponent("receipts", isDirectory: true) }

    /// The receipts of `from` to `to` (YYYY-MM-DD) for an accountant, as two files to share:
    /// tafs cloud's answer as it came (KIFF's receipts exactly as issued) and its CSV. Nil, with
    /// why in words, when they weren't exported.
    func exportReceipts(from: String, to: String) async -> (files: [URL]?, missing: Int, why: String?) {
        guard mode == .kiff else { return (nil, 0, Words.Error.signInFirst) }
        let export: TafsCloud.ReceiptsExport
        do { export = try await cloud.exportReceipts(from: from, to: to) } catch { return (nil, 0, error.localizedDescription) }
        do {
            let dir = Self.receiptFiles
            try? FileManager.default.removeItem(at: dir)
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let stem = "receipts-\(export.from)-to-\(export.to)"
            let json = dir.appendingPathComponent("\(stem).json"), csv = dir.appendingPathComponent("\(stem).csv")
            try export.json.write(to: json, options: .completeFileProtection)
            try Data(export.csv.utf8).write(to: csv, options: .completeFileProtection)
            return ([json, csv], export.missing, nil)
        } catch {
            return (nil, 0, error.localizedDescription)
        }
    }

    /// The period's credits as a file to share (docs/accounts.md › The export), replaced at each export and removed with
    /// the other exported files. Nil, with why, when it wasn't exported.
    func exportCredits(period: String) async -> (file: URL?, why: String?) {
        guard mode == .kiff else { return (nil, Words.Error.signInFirst) }
        let csv: Data
        do { csv = try await cloud.creditsCSV(period: period) } catch { return (nil, error.localizedDescription) }
        do {
            let dir = Self.exportedFiles.appendingPathComponent("credits", isDirectory: true)
            try? FileManager.default.removeItem(at: dir)
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let file = dir.appendingPathComponent("tafs-credits-\(period).csv")
            try csv.write(to: file, options: .completeFileProtection)
            return (file, nil)
        } catch {
            return (nil, error.localizedDescription)
        }
    }

    // MARK: Exporting one's own chats

    /// The person's own chats, trials and notes, as two files to save or share
    /// (kiff/tafs#424): `tafs-chats.json` and `tafs-chats.txt`. Nil, with why, when it
    /// wasn't exported. The sample's UI test exports the sample's own words.
    /// Why the chats weren't exported, by what came back, as Android's `ErrorWords.of` and Windows': tafs cloud's own line for a
    /// refusal as it comes (it says what happened), else what its status means after "Your chats weren't exported." (a 5xx is
    /// ours, a 401 a sign-in), and "check your connection" only when no answer came.
    nonisolated static func exportWhy(_ error: Error) -> String {
        guard let refused = error as? TafsCloud.CloudError else { return Words.Connect.chatsWereNotExportedCheck }
        // Status 0 is this app's own: an answer that isn't an export.
        guard refused.status != 0 else { return Words.Export.notExported(why: Words.Error.ours) }
        let own = [refused.line, refused.words].compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }.first { !$0.isEmpty }
        return own ?? Words.Export.notExported(why: PlainError.words(status: refused.status))
    }

    func exportChats() async -> (files: [URL]?, why: String?) {
        let export: (json: Data, text: String)
        do {
            if mode == .sample, Screenshots.enabled {
                export = try TafsCloud.splitExport(Self.sampleExport(tafs, at: clock()))
            } else {
                guard mode == .kiff else { return (nil, Words.Export.signInFirst) }
                export = try await cloud.exportChats()
            }
        } catch {
            return (nil, Self.exportWhy(error))
        }
        do {
            let dir = Self.exportedFiles
            try? FileManager.default.removeItem(at: dir)
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let json = dir.appendingPathComponent("tafs-chats.json"), text = dir.appendingPathComponent("tafs-chats.txt")
            try export.json.write(to: json, options: .completeFileProtection)
            try Data(export.text.utf8).write(to: text, options: .completeFileProtection)
            return ([json, text], nil)
        } catch {
            return (nil, Words.Chat.chatsWereNotExportedCould(device: "\(ThisDevice.kind)"))
        }
    }

    /// The sample's export, shaped as tafs cloud's, for the UI test.
    private static func sampleExport(_ tafs: [Taf], at now: Date) -> Data {
        let at = ISO8601DateFormatter().string(from: now)
        let body: [String: Any] = [
            "exported_at": at, "account": "sample", "person": "sample",
            "tafs": tafs.map { ["id": $0.id.uuidString, "name": $0.name, "chats": [], "notes": []] },
            "readable": Words.Chat.chatsTafsExported(at: "\(at)") + tafs.map { Words.Chat.noChats(name: "\($0.name)") }.joined(separator: "\n"),
        ]
        return (try? JSONSerialization.data(withJSONObject: body)) ?? Data("{}".utf8)
    }

    private func sampleMessage(_ from: TafsCloud.ChatMessage.From, _ text: String, session: String = "sample") -> TafsCloud.ChatMessage {
        TafsCloud.ChatMessage(at: clock(), from: from, text: text, session: session)
    }

    private static func sampleHello(_ taf: Taf) -> String {
        Words.Sample.hello(name: "\(taf.name)", now: "\(taf.now)")
    }

    /// A sample taf answers every message from its own record: what it did and what waits. It never reads what a message
    /// means (no word decides a pause or a reply); pausing and resuming are the taf's own Pause button.
    private func sampleReply(to text: String, tafID: UUID) -> String {
        guard taf(tafID) != nil else { return Words.Sample.Reply.gone }
        let done = entries(for: tafID).prefix(3).map { "• " + $0.title }
        let waiting = heldCalls(for: tafID).count
        var lines: [String] = []
        lines.append(done.isEmpty ? Words.Sample.Reply.nothingDone : Words.Sample.Reply.lately(done: done.joined(separator: "\n")))
        if waiting > 0 { lines.append(Words.Sample.Reply.waiting(count: waiting)) }
        lines.append(Words.Sample.Reply.note)
        if Screenshots.sampleReplyLinks { lines.append(Screenshots.sampleLinks) }
        return lines.joined(separator: "\n\n")
    }

    // MARK: Sample data

    /// Fills the app with sample tafs and a morning of work. Labelled as sample in the UI.
    func loadSample() async {
        guard tafs.isEmpty else { return }
        for key in ["leads", "deploys", "access", "parcels", "support"] {
            guard let t = TafTemplates.template(key) else { continue }
            let draft = TafDraft(name: t.name, job: t.job, tools: t.tools, rules: t.rules, templateKey: t.key)
            await start(draft, confirm: false)
        }
        // Two rounds: a few actions within the Cards, and two held for the owner.
        // Pulling to refresh plays the next round.
        playNextDemoActions()
        playNextDemoActions()
        // Support replies has answered tickets since the morning, not only the one the Record shows:
        // 12 of its 40 today, so its bar, the list and its Card all say 28 left, as the Card screen does.
        if let i = tafs.firstIndex(where: { $0.name == TafTemplates.support.name }) {
            tafs[i].counted["reply_ticket"] = Self.sampleRepliesToday
            save()
        }
        // Browser batch 2's Needs you over the sample: a stopped sign-in holding a run, and one that needs you soon.
        if Screenshots.browser { signInNeeds = SampleScreens.browserSignIns }
        if Screenshots.asks { loadSampleAsks() }
        if Screenshots.enabled, Screenshots.screen == "card", let i = tafs.firstIndex(where: { $0.name == TafTemplates.support.name }) {
            tafs[i].kiffCards = Screenshots.cards(tafs[i])
        }
        if let support = tafs.first(where: { $0.name == TafTemplates.support.name }) {
            chats[support.id] = [
                sampleMessage(.taf, Self.sampleHello(support)),
                sampleMessage(.owner, Words.Sample.Chat.question),
                sampleMessage(.taf, sampleReply(to: Words.Sample.Chat.question, tafID: support.id)),
            ]
            if Screenshots.turns {
                chats[support.id]?.append(contentsOf: [
                    sampleMessage(.said, Words.Sample.Chat.question),
                    sampleMessage(.voice, Self.sampleHello(support)),
                ])
                // The mockup's "After the call" lands at the chat's newest, so Support replies has no held card waiting, which
                // would land the chat on the card instead (the demo rounds above held two).
                held.removeAll { $0.tafID == support.id }
                if let i = tafs.firstIndex(where: { $0.id == support.id }) { tafs[i].state = .working }
            }
        }
    }

    /// `-sampleAsks`: what a phone meets that the sample has no server for. A computer with no name (shown by KIFF's id for it) asks to switch Support replies to its
    /// version 2, drawn with its Card in force as what stays, and Approve; it asks for version 3 too, a request this phone can't
    /// read, so it has no frame and Decline alone. And one of the sample's held calls is held again for a taf this device doesn't
    /// name, which takes Refuse alone. Words of the sample's own: nothing new to say.
    private func loadSampleAsks() {
        guard let support = tafs.first(where: { $0.name == TafTemplates.support.name }) else { return }
        let agent = "sample-support", cloudID = "tf_sample_support"
        holderIDs[agent] = support.id
        cloudTafs[agent] = TafsCloud.CloudTaf(id: cloudID, name: support.name, job: support.job, kiffAgent: agent, status: "live",
                                              nextRun: nil, lastRun: nil)
        let versions = cloud.baseURL.appendingPathComponent("v1/tafs/\(cloudID)/versions")
        let stays = Ask(id: "sample-ask-version", status: "open", computer: "mac-sample", method: "POST",
                        url: versions.appendingPathComponent("2/switch").absoluteString, body: "{}", bodySha256: Self.sampleAskBody)
        let unread = Ask(id: "sample-ask-unread", status: "open", computer: "mac-sample", method: "POST",
                         url: versions.appendingPathComponent("3/switch").absoluteString, body: "{}", bodySha256: Self.sampleAskBody)
        asks = [stays, unread]
        askFrames = [stays.id: .versionKept(note: nil, kept: [support.card.rules.map { "\($0.label): \($0.summary)" }])]
        if var other = held.first {
            other.id = UUID()
            other.tafID = UUID()
            held.append(other)
        }
    }

    /// `-sampleCoachCards`: Coach's chat over the sample, with what the sample has no server for. A card with Approve for
    /// Support replies, whose KIFF draft is headed by KIFF's own title with the taf's job quoted in it (`card_title`); and a
    /// change's card for version 8 of its dial, drawn while 7 is live, which reads version 8 live a few seconds after the card is first seen, as a yes
    /// on another device makes it: the card then says it's live, with no yes of its own. Words of the sample's own.
    private func loadSampleCoachCards() {
        guard let support = tafs.first(where: { $0.name == TafTemplates.support.name }) else { return }
        let agent = "sample-support", cloudID = "tf_sample_support"
        holderIDs[agent] = support.id
        cloudTafs[agent] = TafsCloud.CloudTaf(id: cloudID, name: support.name, job: support.job, kiffAgent: agent, status: "live",
                                              nextRun: nil, lastRun: nil)
        func json(_ object: Any) -> Data { (try? JSONSerialization.data(withJSONObject: object)) ?? Data() }
        let message: [String: Any] = ["at": "2026-12-29T08:59:00.000Z", "from": "owner", "kind": "message",
                                      "text": Words.Sample.Chat.question, "session": "s1"]
        // The sample's own connection for Support replies (`grants.json`), so the card reads its grant as planque lists it.
        if let sample = SampleScreens.grants { grants = sample }
        let card: [String: Any] = ["type": "approval", "id": "sample-card", "grant": "g_sample_gmail_support", "draft": "d_sample"]
        let dial: [String: Any] = ["type": "knob", "id": "sample-dial-v8", "taf_id": cloudID, "version": 8]
        let components: [Any] = [
            ["at": "2026-12-29T09:00:00.000Z", "session": "s1", "run": "r1", "seq": 2, "component": card] as [String: Any],
            ["at": "2026-12-29T09:01:00.000Z", "session": "s1", "run": "r1", "seq": 3, "component": dial] as [String: Any],
        ]
        let thread: [String: Any] = ["messages": [message] as [Any], "components": components]
        if let read = try? TafsCloud.setupThread(decoding: json(thread)) { setupThread = read }
        let draft: [String: Any] = ["id": "d_sample", "agent_id": agent, "status": "draft", "version": "v1", "label": support.name,
                                    "job": support.job, "card_title": "\(support.name): \u{201C}\(support.job)\u{201D}",
                                    // The Card it signs, in the sample taf's own rules' words: the card draws its title over these.
                                    "cards": [["title": support.name, "lines": support.card.rules.map { "\($0.label): \($0.summary)" }] as [String: Any]] as [Any]]
        setupDrafts["d_sample"] = try? KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: json(draft))
        let waiting: [String: Any] = ["version": 7, "draft": ["version": 8, "wakes": ["09:00"], "what": [Any](), "results": [Any]()] as [String: Any]]
        knobs[support.id] = try? KIFFClient.decoder.decode(TafsCloud.Knob.self, from: json(waiting))
        let tafID = support.id
        sampleChangeWentLive = NotificationCenter.default.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil,
                                                                       queue: .main) { [weak self] _ in
            Task { @MainActor in
                guard let self, let seen = self.sampleChangeWentLive else { return }
                NotificationCenter.default.removeObserver(seen)
                self.knobs[tafID] = try? KIFFClient.decoder.decode(TafsCloud.Knob.self, from: Data(#"{"version":8,"wakes":[]}"#.utf8))
            }
        }
    }

    /// `-sampleCoachCards`: the change card's version went live on another device, and coming back to the app shows it, as
    /// the app reads again then: on the first return from the background, never on a clock, so a slow runner still films
    /// the card waiting first. Once.
    private var sampleChangeWentLive: NSObjectProtocol?

    /// `-sampleTrialInstall`'s try's Card, as KIFF's draft would carry it: one new Card, in the sample taf's own rules' words.
    private var sampleTrialDraft: KIFFClient.AgentDraft?

    /// `-sampleTrialInstall`: Support replies tries version 2 under a Card of its own, its chat open, with nothing of a server's.
    private func loadSampleTrial() {
        guard let support = tafs.first(where: { $0.name == TafTemplates.support.name }) else { return }
        func json(_ object: Any) -> Data { (try? JSONSerialization.data(withJSONObject: object)) ?? Data() }
        let now = ISO8601DateFormatter().string(from: Date())
        let open: [String: Any] = ["id": "trial_sample", "n": 2, "draft": "d_sample_trial", "started": now, "used": now]
        guard let trial = try? KIFFClient.decoder.decode(TafsCloud.OpenTrial.self, from: json(open)) else { return }
        let lines = support.card.rules.map { "\($0.label): \($0.summary)" }
        let card: [String: Any] = ["title": support.name, "lines": lines]
        let draft: [String: Any] = ["id": "d_sample_trial", "agent_id": "sample-support", "status": "draft", "version": "v2",
                                    "label": support.name, "cards": [card] as [Any]]
        sampleTrialDraft = try? KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: json(draft))
        setTrial(trial, of: support.id)
    }

    /// `-sampleVersionSheet`'s Card drafts, by id, as KIFF would send them: what `versionCard` answers on the sample.
    private(set) var sampleVersionDrafts: [String: KIFFClient.AgentDraft] = [:]

    /// `-sampleVersionSheet`: Support replies' page opens on its versions, 1 live, 2 drafted with KIFF's lines by category,
    /// 3 taking a Card away with none of them, with nothing of a server's.
    private func loadSampleVersionSheet() {
        guard let support = tafs.first(where: { $0.name == TafTemplates.support.name }) else { return }
        func json(_ object: Any) -> Data { (try? JSONSerialization.data(withJSONObject: object)) ?? Data() }
        let now = ISO8601DateFormatter().string(from: Date())
        let card: [String: Any] = ["id": "c_sample", "title": support.name,
                                   "lines": support.card.rules.map { "\($0.label): \($0.summary)" }]
        let lines: [[String: Any]] = support.card.rules.map { ["group": "goes_ahead", "category": "change",
                                                               "words": "\($0.label): \($0.summary)"] }
        let retires: [[String: Any]] = [["id": "c_sample_old", "current": ["id": "c_sample_old", "grants": [["action": "sample_reply", "title": support.name]]]]]
        let drafts: [[String: Any]] = [
            ["id": "d_sample_lines", "agent_id": "sample-support", "status": "draft", "version": "v2", "label": support.name,
             "category_lines": lines, "cards": [card], "retires": retires],
            ["id": "d_sample_unsaid", "agent_id": "sample-support", "status": "draft", "version": "v3", "label": support.name,
             "cards": [card], "retires": retires],
        ]
        sampleVersionDrafts = Dictionary(uniqueKeysWithValues: drafts.compactMap { d in
            (try? KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: json(d))).map { (d["id"] as? String ?? "", $0) }
        })
        let list: [[String: Any]] = [
            ["n": 1, "by": "setup", "created": now, "live": true],
            ["n": 2, "by": "setup", "created": now, "live": false, "draft": "d_sample_lines"],
            ["n": 3, "by": "setup", "created": now, "live": false, "draft": "d_sample_unsaid"],
        ]
        versions[support.id] = list.compactMap { try? KIFFClient.decoder.decode(TafsCloud.Version.self, from: json($0)) }
        requestedTafPage = TafPageRequest(taf: support.id, page: .versions)
    }

    /// The SHA-256 of the sample requests' body, `{}`: a request is read only where its body is the one its hash names
    /// (`Asks.bodyMatches`), the sample's as any other.
    static let sampleAskBody = "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a"

    /// The replies Support replies has sent today in the sample: as many as the Card screen's
    /// live Card counts (`Screenshots.cards`), so every screen says the same 28 left of 40.
    static let sampleRepliesToday = 12

    // MARK: Saving the sample

    private func save() {
        guard mode == .sample, let store else { return }
        store.save(SampleStore.Snapshot(tafs: tafs, held: held, record: record,
                                        scriptPosition: scriptPosition, templateOf: templateOf))
    }

    private func apply(_ s: SampleStore.Snapshot) {
        tafs = s.tafs; held = s.held; record = s.record
        scriptPosition = s.scriptPosition; templateOf = s.templateOf
        notifyHeld()
    }

    // MARK: Helpers

    /// Removes `call`, matched by KIFF's id when it has one, so a refresh while the
    /// answer was on its way still removes the right hold.
    private func resolve(_ call: HeldCall) {
        held.removeAll { same($0, call) }
        notifyHeld()
    }

    private func same(_ a: HeldCall, _ b: HeldCall) -> Bool {
        if let id = b.kiffID { return a.kiffID == id }
        return a.id == b.id
    }

    private func notifyHeld() {
        // Coach's own holds are named Coach where no taf names them.
        let coach = holderIDs[Self.setupAgent].map { [$0: Words.Coach.title] } ?? [:]
        onHeldChanged?(held, tafs + otherAgents, coach)
    }

    private func amountLine(_ p: ProposedAction, _ tail: String) -> String {
        if let amount = p.amount { return "\(amount.formatted), \(tail)" }
        return Eyebrow.caps(String(tail.prefix(1)), locale: Words.locale) + tail.dropFirst()
    }

    private func log(_ tafID: UUID, _ kind: RecordEntry.Kind, _ title: String, _ detail: String, signature: String? = nil) {
        record.insert(RecordEntry(tafID: tafID, kind: kind, title: title, detail: detail, at: clock(), signature: signature), at: 0)
    }

    /// The owner's answers to KIFF's held calls, by their record id, until KIFF records the
    /// outcome (kiff/tafs#138): a refresh just after an answer still reads the call as held.
    private var decided: [UUID: RecordEntry] = [:]

    /// Records the owner's answer to a held call where the call was held, under the id KIFF's
    /// record gives it (its proposal's), so it folds the card in place, a refresh doesn't lose
    /// it, and once KIFF records the outcome the two are one line (kiff/tafs#138, item 51).
    private func decide(_ call: HeldCall, _ kind: RecordEntry.Kind, _ title: String, _ detail: String, signature: String?) {
        let id = (call.proposalID ?? call.kiffID).map(KIFFMapping.recordID) ?? UUID()
        var entry = RecordEntry(id: id, tafID: call.tafID, kind: kind, title: title, detail: detail, at: call.heldAt, signature: signature)
        if kind == .approved { entry.ownerApproved = true }
        // An approval that went through ticks (Haptics); a refusal is the person's own choice.
        if kind == .approved { Haptics.success() }
        entry.byYou = true
        record.removeAll { $0.id == id }
        record.insert(entry, at: 0)
        if call.kiffID != nil { decided[id] = entry }
    }

    /// What each Record line acted on (kiff/tafs#167): the call_refs of each taf with a line
    /// KIFF hashed a resource for, read from tafs cloud. Best effort: a taf whose calls can't
    /// be read keeps its lines without the payment.
    private func nameRecordLines(gen: Int) async {
        let tafIDs = Set(record.filter { $0.onHash != nil && $0.onValue == nil }.map(\.tafID))
        let cloudIDs = tafIDs.compactMap { cloudTaf(for: $0)?.id }
        guard !cloudIDs.isEmpty else { return }
        var refs: [String: String] = [:]
        for id in cloudIDs {
            guard let list = try? await cloud.calls(id), gen == accountGeneration else { continue }
            for r in list { refs[r.invocation] = r.value }
        }
        guard gen == accountGeneration, !refs.isEmpty else { return }
        record = KIFFMapping.naming(record, refs: refs)
    }

    /// KIFF's record with the owner's answers it doesn't have yet: an answered call KIFF
    /// still lists as held, or not yet at all, reads as answered. Once KIFF has the outcome,
    /// its record carries the call and the answer is let go: a bridge until
    /// KIFF catches up, not a second record.
    func withDecisions(_ kiff: [RecordEntry]) -> [RecordEntry] {
        let (out, settled) = Self.merge(kiff, decided: decided)
        settled.forEach { decided[$0] = nil }
        return out
    }

    /// The record to show, and the answers KIFF now has an outcome for.
    static func merge(_ kiff: [RecordEntry], decided: [UUID: RecordEntry]) -> (record: [RecordEntry], settled: Set<UUID>) {
        var out = kiff
        var settled: Set<UUID> = []
        for (id, mine) in decided {
            if let i = out.firstIndex(where: { $0.id == id }) {
                if out[i].kind == .held {
                    out[i] = mine
                } else if out[i].kind == mine.kind {
                    // KIFF's outcome says what the owner decided: the line keeps the owner's
                    // words for it ("Refused by you · 08:56 · …"), so it doesn't change on
                    // screen (kiff/tafs#206).
                    out[i].title = mine.title
                    out[i].byYou = mine.byYou
                } else {
                    settled.insert(id)
                }
            } else {
                out.append(mine)
            }
        }
        return (out.sorted { $0.at > $1.at }, settled)
    }

    // MARK: Doors and live updates

    /// Each taf's doors, one model per taf, shared by its Doors tab and its chat.
    private var doorModels: [UUID: DoorsModel] = [:]
    /// The open knocks of each taf whose doors were read, placed in its chat at their times.
    @Published private(set) var chatKnocks: [UUID: [TafsCloud.Knock]] = [:]

    /// The taf's doors, read with this person's session; none until tafs cloud runs the taf.
    func doors(for tafID: UUID) -> DoorsModel? {
        if let d = doorModels[tafID] { return d }
        // The screenshots draw a sample's doors, with no taf on tafs cloud.
        guard let id = cloudTaf(for: tafID)?.id ?? (Screenshots.enabled ? "sample" : nil) else { return nil }
        let d = DoorsModel(cloud: cloud, tafID: id, sign: { [weak self] method, path, body, reason in
            guard let self else { throw CancellationError() }
            return try await self.signDoorRequest(method: method, path: path, body: body, reason: reason)
        }, proof: { [weak self] in
            // A Slack door goes only on the taf's own bot connection: tafs cloud reads it with this proof.
            guard let self, self.mode == .kiff else { return nil }
            self.planque.tenant = self.kiffTenant
            return try? await self.planque.grantsReadProof(signedBy: self.planqueSigning())
        })
        d.onKnocks = { [weak self] knocks in self?.chatKnocks[tafID] = knocks }
        doorModels[tafID] = d
        return d
    }

    /// A change to a door "From another application", signed as a taf's removal is: the approval key signs
    /// `kiff.request.v1` over the method, path and raw body, behind Face ID or Touch ID each time. The answer is the
    /// `KIFF-Device-Signature` header's value; tafs cloud asks KIFF whether this phone signed it.
    /// Approves Coach's drafted door for a taf tafs cloud runs, signed over exactly the draft's `body` (Face ID or Touch ID),
    /// Answers the door it opened and its first key, shown once by the card.
    func approveDoorDraft(cloudTaf: String, draft: TafsCloud.DoorDraft, reason: String) async throws -> TafsCloud.AddedAPIDoor {
        try await cloud.approveDoorDraft(cloudTaf, draft: draft) { [weak self] method, path, body in
            guard let self else { throw CancellationError() }
            return try await self.signDoorRequest(method: method, path: path, body: body, reason: reason)
        }
    }

    func signDoorRequest(method: String, path: String, body: Data, reason: String) async throws -> String {
        guard mode == .kiff, let tenant = kiffTenant else { throw TafsCloud.CloudError(status: 0, message: Words.Error.signInFirstOnDevice(device: "\(ThisDevice.kind)")) }
        let signedAt = SigningTime.next()
        let message = KIFFClient.requestMessage(tenant: tenant, method: method, uri: path, body: body, signedAt: signedAt)
        let signature = try await signer.signApproval(message, reason: reason)
        return "t=\(signedAt),v1=\(signature)"
    }

    /// A silent push from tafs cloud saying what changed (docs/approvals.md, "Live updates"):
    /// only its kind and the taf. The phone reads again what the kind names, with its own
    /// session, and trusts nothing from the push itself: the list for taf, halted and resumed,
    /// the taf's doors for knock, and the taf's thread where it's been read. planque's grants
    /// are read too, since tafs cloud never sees them: a connection its vendor signed out
    /// shows after the next push, whatever it named.
    func liveChange(_ change: String, cloudTafID: String?) async {
        guard mode == .kiff, signedIn else { return }
        let tafID = cloudTafID.flatMap { id in cloudTafs.first { $0.value.id == id }.flatMap { holderIDs[$0.key] } }
        switch change {
        case "computer_ask":
            // A computer asks this phone to sign an act (design/add-this-mac.md): the asks are read again with this phone's
            // own session, never from the push.
            await loadAsks()
            return
        case "knock":
            if let tafID { await doorModels[tafID]?.load() }
            await refreshConnections()
        case "taf", "halted", "resumed":
            // A refresh reads planque's grants too.
            await refresh()
        case "taf_chat":
            // A message in the person's chat with the taf, from any device, or its run answered (the owner's call 2b): only
            // that chat is read again, where it's open.
            break
        default:
            return
        }
        if let tafID, change == "taf" || change == "knock" || change == "taf_chat", chats[tafID] != nil { await loadChat(tafID) }
        // Its work too, where its page has read it.
        if let tafID, change == "taf", works[tafID] != nil { await loadWork(tafID) }
        // Coach isn't in Home's list: its own id reads its chat again where it has been read, and the dial of each change card
        // waiting there, so a card answered on another device loses its buttons here at once (docs/approvals.md, "Live updates").
        if change == "taf" || change == "taf_chat", let id = cloudTafID, id == setupTaf?.id,
           !setupThread.messages.isEmpty || !setupThread.components.isEmpty {
            await loadSetupThread()
            for taf in knobCardsWaiting { await loadKnob(taf) }
        }
    }

    // MARK: A taf's work (docs/reliability.md)

    /// Where each taf's work stands, as tafs cloud says, once read; why it couldn't be read,
    /// or a Send again didn't go; and the requests whose reply is being sent again, by run.
    @Published private(set) var works: [UUID: TafsCloud.TafWork] = [:]
    @Published private(set) var workErrors: [UUID: String] = [:]
    @Published private(set) var sendingAgain: Set<String> = []

    /// What each taf made and keeps up to date (contracts/taf-item.json), once read: every page read so far, newest
    /// change first, and the cursor of the next while tafs cloud has one. A taf whose items aren't kept (a 404) has
    /// none, and nothing is drawn.
    struct TafItems: Equatable {
        var items: [TafsCloud.TafItem] = []
        var next: String?
        var loading = false
    }
    @Published private(set) var tafItems: [UUID: TafItems] = [:]

    /// Reads where the taf's work stands: its requests and skipped firings, in tafs cloud's words.
    func loadWork(_ tafID: UUID) async {
        guard mode == .kiff, let c = cloudTaf(for: tafID) else { return }
        let gen = accountGeneration, presentation = presentationGeneration
        do {
            let work = try await cloud.work(c.id)
            guard gen == accountGeneration, presentation == presentationGeneration else { return }
            works[tafID] = work
            workErrors[tafID] = nil
        } catch is CancellationError {
        } catch let error as URLError where error.code == .cancelled {
        } catch {
            guard gen == accountGeneration, presentation == presentationGeneration else { return }
            workErrors[tafID] = Words.Work.notRead(why: "\(error.localizedDescription)")
        }
    }

    /// Reads a taf's items: the first page again, or with `more` the next. A failure keeps what's drawn, as the Mac's and
    /// Windows'; More stays while tafs cloud names a next page.
    func loadItems(_ tafID: UUID, more: Bool = false) async {
        guard mode == .kiff, let c = cloudTaf(for: tafID) else { return }
        var kept = tafItems[tafID] ?? TafItems()
        // One read at a time: a first page asked while More is on its way is dropped, not queued; the More's answer
        // still lands, and the next opening reads the first page again.
        guard !kept.loading else { return }
        let cursor = more ? kept.next : nil
        if more && cursor == nil { return }
        kept.loading = true
        tafItems[tafID] = kept
        let gen = accountGeneration, presentation = presentationGeneration
        let page = try? await cloud.items(c.id, after: cursor)
        guard gen == accountGeneration, presentation == presentationGeneration else { return }
        var now = tafItems[tafID] ?? TafItems()
        now.loading = false
        if let page {
            now.items = more ? page.after(now.items) : page.items
            now.next = page.next
        }
        tafItems[tafID] = now
    }

    /// Answer within: the owner's promise for a taf, whole hours or nil to clear it. tafs cloud
    /// checks and keeps it, so the work is read again after, whatever came of it; a promise that
    /// couldn't be set says why under the work.
    func setPromise(_ tafID: UUID, hours: Int?) async {
        guard mode == .kiff, let c = cloudTaf(for: tafID) else { return }
        workErrors[tafID] = nil
        let gen = accountGeneration
        var failed: String?
        do {
            try await cloud.setPromise(c.id, hours: hours)
        } catch {
            failed = Words.Work.answerWithinNotSet(why: "\(error.localizedDescription)")
        }
        guard gen == accountGeneration else { return }
        await loadWork(tafID)
        if let failed { workErrors[tafID] = failed }
    }

    /// Send again: a door reply given up on after its tries goes once more. It does no work
    /// and signs nothing. The work is read again after, whatever came of it.
    func sendAgain(_ tafID: UUID, run: String, place: String = "door_reply") async {
        guard mode == .kiff, let c = cloudTaf(for: tafID), sendingAgain.insert(run).inserted else { return }
        workErrors[tafID] = nil
        let gen = accountGeneration
        var failed: String?
        do {
            try await cloud.sendAgain(c.id, run: run, place: place)
        } catch {
            failed = Words.Work.notSentAgain(why: "\(error.localizedDescription)")
        }
        sendingAgain.remove(run)
        guard gen == accountGeneration else { return }
        await loadWork(tafID)
        // Said after the work is read again, so the read doesn't clear it.
        if let failed { workErrors[tafID] = failed }
    }

    // MARK: Connections (planque, #51)

    /// The account's planque grants: connections, and connections waiting for the owner.
    @Published private(set) var grants: [PlanqueClient.Grant] = []
    /// KIFF's words for each grant's profile, by grant id, once read and checked.
    @Published private(set) var profileWords: [String: ProfileWords] = [:]
    /// Why a grant's words couldn't be shown, by grant id.
    @Published private(set) var profileWordsError: [String: String] = [:]

    /// Reads KIFF's words for `grant`'s profile with this person's session, checked against
    /// the profile shown. A grant with no profile has none to read.
    func loadProfileWords(for grant: PlanqueClient.Grant) async {
        guard let profile = grant.profile else { return }
        if let words = profileWords[grant.id], (try? ProfileWords.digest(profile)) == words.profileSHA256 { return }
        do {
            let words = try await kiff.profileWords(for: profile)
            profileWords[grant.id] = words
            profileWordsError[grant.id] = nil
        } catch {
            profileWords[grant.id] = nil
            profileWordsError[grant.id] = (error as? LocalizedError)?.errorDescription ?? ProfileWords.Failure.notWords.errorDescription
        }
    }

    /// The words to show for `grant`: only KIFF's words for exactly its profile.
    func shownWords(for grant: PlanqueClient.Grant) -> ProfileWords? {
        guard let profile = grant.profile, let words = profileWords[grant.id],
              (try? ProfileWords.digest(profile)) == words.profileSHA256 else { return nil }
        return words
    }

    /// The vendor of each connected tool, by its name in KIFF: what a refusal names.
    private var toolVendors: [String: String] {
        Dictionary(grants.filter(\.connected).flatMap { g in (g.tools ?? []).map { ($0, g.vendor) } }, uniquingKeysWith: { first, _ in first })
    }
    /// Approvals refused for the request itself (kiff/tafs#138): "<card id>|<grant digest>".
    /// Sent again unchanged, they'd fail the same way: Setup has to change the request.
    @Published private(set) var refusedRequests: Set<String> = []
    /// Set by connect when its failure is the request's own, not the network's or a sign-in's.
    private var failureIsTheRequests = false
    /// The approval cards whose grant was read since the app first saw them (kiff/tafs#138):
    /// a grant read before a new approval of it says nothing about that approval.
    private var grantsReadFor: Set<String> = []
    /// The grant being connected now, so a second tap starts nothing.
    @Published private(set) var connecting: String?
    /// The account this phone enrolled with planque, kept in the Keychain across launches.
    static let planqueAccount = "planque.enrolled"
    /// The account this phone enrolled with planque, as last read or saved.
    private var planqueTenant: String?

    /// Whether this phone is set up with planque for the signed-in account.
    var planqueReady: Bool {
        guard mode == .kiff, let tenant = kiffTenant else { return false }
        if planqueTenant == nil { planqueTenant = Keychain.load(Self.planqueAccount) }
        return planqueTenant == tenant
    }

    /// Records that this phone is enrolled with planque for `tenant`.
    func planqueSetUp(for tenant: String) {
        planqueTenant = tenant
        Keychain.save(tenant, for: Self.planqueAccount)
    }

    /// The account whose connections planque last listed to this device's own signature, this session. A second device of the
    /// account (an iPad signed in after the phone set connected tools up) never enrols itself: Coach is started and its apps are
    /// connected already, so nothing on it asks. planque shows the account's connections to any device KIFF knows
    /// (kiff/planque#10, `loadDeviceID`), so it reads them as Android does, and once planque answers, it lists them, its Chromes
    /// too. Enrolment (`planqueReady`) stays what a connection's approval checks and asks for first.
    private var planqueReadFor: String?

    /// Whether this device reads the account's connections and Chromes from planque: set up with it, or listed to by it.
    var planqueReads: Bool {
        guard mode == .kiff, let tenant = kiffTenant else { return false }
        return planqueReady || planqueReadFor == tenant
    }

    /// Before one of planque's writes from a list this device reads (`planqueReads`): a device that never set itself up is set
    /// up first, behind its own Face ID, as Pair a Chrome and a sign-in's approval set it up, so no button it draws does
    /// nothing. True when it's set up; a declined Face ID stops quietly (`quietStop`), a failure says why (`lastError`).
    private func setUpForWrite(tenant: String) async -> Bool {
        if planqueReady { return true }
        lastError = nil
        return await enrolThisPhone(tenant: tenant)
    }

    /// A taf's connections: the grants made for its KIFF agent that are connected, whose
    /// sign-in planque holds while Setup chooses the tools, so the owner can end it, or that
    /// its vendor signed out, so the owner signs in again.
    func connections(for tafID: UUID) -> [PlanqueClient.Grant] {
        guard let agent = holderIDs.first(where: { $0.value == tafID })?.key else { return [] }
        return grants.filter { $0.request.agent == agent && ($0.connected || $0.holdsSignIn || $0.needsReconnect || $0.waitingSignIn) }
    }

    /// A connection's last failed call (gap 13): the newest call through one of its tools that
    /// wasn't done, its taf's own first, in KIFF's words for it. Nil when none is in the record.
    func lastFailure(_ g: PlanqueClient.Grant) -> String? {
        Self.lastFailure(g, record: record, ownTaf: holderIDs[g.request.agent])
    }

    nonisolated static func lastFailure(_ g: PlanqueClient.Grant, record: [RecordEntry], ownTaf: UUID?) -> String? {
        let actions = Set(g.tools ?? g.request.tools.filter(\.tafs).map(\.action))
        guard !actions.isEmpty else { return nil }
        let failed = record.filter { $0.kind == .notDone && $0.action.map(actions.contains) == true }
        let own = failed.filter { $0.tafID == ownTaf }
        guard let last = (own.isEmpty ? failed : own).max(by: { $0.at < $1.at }) else { return nil }
        return Words.Connect.lastFailed(title: "\(last.title)", detail: "\(last.detail)")
    }

    /// The taf's connection its vendor signed out, if one is: the taf can't use those tools
    /// until the owner signs in again, so it waits on the owner in the list, in planque's words.
    func signedOut(_ tafID: UUID) -> PlanqueClient.Grant? {
        guard let agent = holderIDs.first(where: { $0.value == tafID })?.key else { return nil }
        return grants.first { $0.request.agent == agent && $0.needsReconnect }
    }

    /// Sign in again on a connection its vendor signed out (docs/connect-apps.md, as Android's `startReconnect`), its first
    /// step: the start of the connection's approval sheet (`ConnectApprovalSheet`, the one a new connection uses), which shows
    /// planque's words for it as it is now and KIFF's for its profile, then Approve. Nothing is signed or sent here. Nil when
    /// nothing is asked: a provider's connection is disconnected and connected again instead, said in `reconnectErrors`.
    func reconnectStart(_ grant: PlanqueClient.Grant, fresh: Bool = false) -> TafsCloud.ConnectStart? {
        lastError = nil
        reconnectErrors[grant.id] = nil
        shownTermsChanged = false
        if grant.signsInThroughProvider {
            reconnectErrors[grant.id] = ConnectionFixWords.throughProvider(grant.vendor)
            return nil
        }
        return TafsCloud.ConnectStart(grant: grant.id, again: true, fresh: fresh || grant.reconnectsFresh)
    }

    /// The same for a connection named by its id (a taf's page, tafs cloud's `connect_again`): the connections are read again
    /// first, so the sheet opens on the connection as planque has it now.
    func reconnectStart(id: String, fresh: Bool = false) async -> TafsCloud.ConnectStart? {
        let gen = accountGeneration
        await refreshConnections()
        guard gen == accountGeneration, let grant = grants.first(where: { $0.id == id }) else { return nil }
        return reconnectStart(grant, fresh: fresh)
    }

    /// Approve on Sign in again's sheet: the connection is signed in again in place, on **the digest the sheet drew**
    /// (`shown`), behind one Face ID, then the vendor's own page. A request that changed after it was shown signs nothing, and
    /// the sheet says it's out of date over the new one (`connect`'s check, as a card's). KIFF's words for its profile are
    /// signed into the approval: read here if the sheet hadn't yet. True once planque says connected; else the sheet says why
    /// (`lastError`).
    /// The connections a new sign-in of `grantID` brings back, read alone from planque for its sheet to draw before the yes,
    /// this one first. Nil when it couldn't be read: then the sheet offers no yes, since nothing says which come back.
    /// The new sign-ins planque refused over a list that moved since it was drawn (`fresh_list_changed`): their sheet reads the
    /// list again, so the next yes signs what it draws then (`takeFreshListMoved`).
    private(set) var freshListMoved: Set<String> = []

    /// Whether planque refused `grantID`'s last yes over a list that moved, said once.
    func takeFreshListMoved(_ grantID: String) -> Bool { freshListMoved.remove(grantID) != nil }

    func freshMoves(of grantID: String) async -> [FreshMove]? {
        // Read as the list is (`refreshConnections`): for this account, signed by this phone.
        guard mode == .kiff, let tenant = kiffTenant else { return nil }
        let signer = self.signer
        planque.tenant = tenant
        guard let read = try? await planque.grantAlone(grantID, signedBy: { try signer.signConfirmed($0) }) else { return nil }
        // A planque that serves no list says nothing of the others: none drawn, and no hash signed, as on Android.
        return read.freshMoves ?? []
    }

    /// A new sign-in planque holds after the vendor's page for its person's yes over the account it landed on (`fresh_landed`):
    /// the account, its mode and what a yes brings back, as the grant read alone serves them, drawn before the Face ID.
    struct LandedAsk: Identifiable, Equatable {
        let id: String
        let vendor: String
        let view: FreshLandedView
    }
    @Published private(set) var landedAsk: LandedAsk?
    private var landedAnswer: CheckedContinuation<Bool, Never>?

    /// The person's answer on the landed account's sheet: Yes goes on to Face ID; Not this account, or the sheet closed,
    /// sends nothing, and the new sign-in waits and ends as one never confirmed does.
    func answerLandedAsk(_ yes: Bool) {
        let answer = landedAnswer
        landedAnswer = nil
        landedAsk = nil
        answer?.resume(returning: yes)
    }

    /// A computer's landed yes, signed here (`connect-landed`): the computer signed in and planque holds it, so no sign-in
    /// runs on this phone. This connection's Face ID, then this phone's own body with its own hash of what it drew, with the
    /// approval key and the ask's name, so KIFF closes the ask on it. planque's refusals in its words, else the shared.
    private func approveLandedAsk(_ grant: PlanqueClient.Grant, view: FreshLandedView, ask: Ask) async -> Bool {
        lastError = nil
        guard mode == .kiff, sessionHasApprovalKey, let tenant = kiffTenant,
              let ours = FreshLanded.sha256(account: view.vendorAccount, mode: view.mode, moves: view.list) else { return false }
        let words = shownWords(for: grant)
        if grant.profile != nil, words == nil {
            lastError = PlanqueClient.PlanqueError.wordsUnread.errorDescription
            return false
        }
        let gen = accountGeneration
        do {
            _ = try await signer.sign(Data("tafs.connect.v1|\(tenant)|\(grant.id)|\(grant.digest)".utf8), reason: connectPrompt(grant), grants: true)
        } catch {
            quietStop = ApprovalReadiness.notApproved(error, kind: Biometry.kind)
            return false
        }
        guard gen == accountGeneration else { return false }
        do {
            planque.tenant = tenant
            let approved = try await withApprovalKey { try await planque.connectLandedAsked(grant, ask: ask.id, words: words, landedSHA256: ours) }
            await refreshConnections()
            guard approved.status == "connected" || approved.status == "listed" else {
                lastError = Words.Coach.notConnected(vendor: grant.vendor)
                return false
            }
            return true
        } catch PlanqueClient.PlanqueError.server(_, let code, let said) {
            await refreshConnections()
            lastError = said ?? Self.landedRefusal(code, app: grant.vendor)
            return false
        } catch {
            await refreshConnections()
            lastError = Words.Connect.notConnected(why: "\(error.localizedDescription)")
            return false
        }
    }

    /// The mode's line on the landed account's sheet: live or test in the shared words; none for an app with no modes
    /// ("none"); and "couldn't read" for "unread" or a mode this app doesn't know, never test.
    nonisolated static func landedModeLine(_ mode: String) -> String? {
        switch mode {
        case "live": return Words.Connect.landedModeLive
        case "test": return Words.Connect.landedModeTest
        case "none": return nil
        default: return Words.Connect.landedModeUnread
        }
    }

    /// The yes over the account a held new sign-in landed on (`connect-landed`): the grant is read alone, its account, mode
    /// and list drawn (`landedAsk`); Yes asks Face ID again and signs this phone's own hash of what it drew with the approval
    /// key, never planque's and never in a window. Nothing drawable (the list couldn't be read, or planque's hash isn't what's
    /// drawn): no yes, and the person is told to read it again. planque's own refusals are said in its words, else the shared.
    private func landedYes(_ grant: PlanqueClient.Grant, words: ProfileWords?, gen: Int,
                           confirm: @MainActor () async throws -> Void) async -> PlanqueClient.Grant? {
        guard let tenant = kiffTenant else { lastError = Words.Connect.landedChanged; return nil }
        let signer = self.signer
        planque.tenant = tenant
        let read = try? await planque.grantAlone(grant.id, signedBy: { try signer.signConfirmed($0) })
        guard gen == accountGeneration else { return nil }
        guard let alone = read ?? nil, let view = alone.freshLanded, view.drawable,
              let ours = FreshLanded.sha256(account: view.vendorAccount, mode: view.mode, moves: view.list) else {
            lastError = Words.Connect.landedChanged
            await refreshConnections()
            return nil
        }
        answerLandedAsk(false)
        let yes = await withCheckedContinuation { (answer: CheckedContinuation<Bool, Never>) in
            landedAnswer = answer
            landedAsk = LandedAsk(id: grant.id, vendor: grant.vendor, view: view)
        }
        guard yes, gen == accountGeneration else {
            await refreshConnections()
            return nil
        }
        do {
            try await confirm()
        } catch {
            quietStop = ApprovalReadiness.notApproved(error, kind: Biometry.kind)
            return nil
        }
        guard gen == accountGeneration else { return nil }
        do {
            let approved = try await withApprovalKey { try await planque.connectLanded(alone, words: words, landedSHA256: ours) }
            await refreshConnections()
            guard approved.status == "connected" || approved.status == "listed" else {
                lastError = Words.Coach.notConnected(vendor: grant.vendor)
                return nil
            }
            return grants.first(where: { $0.id == grant.id }) ?? grant.marked(connected: true)
        } catch PlanqueClient.PlanqueError.server(_, let code, let said) {
            await refreshConnections()
            lastError = said ?? Self.landedRefusal(code, app: grant.vendor)
            return nil
        } catch {
            await refreshConnections()
            lastError = Words.Connect.notConnected(why: "\(error.localizedDescription)")
            return nil
        }
    }

    /// planque's refusal of a landed yes in the shared words, where planque sent none: the hold ran out, the app named no
    /// account, or else what was drawn changed.
    nonisolated static func landedRefusal(_ code: String, app: String) -> String {
        switch code {
        case "fresh_landed_expired": return Words.Connect.landedExpired
        case "fresh_landed_unnamed": return Words.Connect.landedUnnamed(app: app)
        default: return Words.Connect.landedChanged
        }
    }

    func reconnect(_ grantID: String, shown: String, fresh: Bool = false, freshMoves: [FreshMove]? = nil) async -> Bool {
        lastError = nil
        reconnectErrors[grantID] = nil
        if let grant = grants.first(where: { $0.id == grantID }), grant.profile != nil, shownWords(for: grant) == nil {
            await loadProfileWords(for: grant)
            if let why = profileWordsError[grantID] {
                lastError = why
                return false
            }
        }
        let done = await connect(grantID: grantID, shown: shown, again: true, fresh: fresh, freshMoves: freshMoves)
        if done?.connected == true { return true }
        if lastError == nil { lastError = quietStop ?? Words.Connect.nothingSignedIn }
        return false
    }

    /// A taf's own Connect again (tafs cloud's `connect_again`), once its sheet signed that same connection in again
    /// (`reconnect`): the taf's page is read again, and once planque says it's connected, the taf shows tafs cloud's
    /// `done_words`.
    func afterConnectAgain(_ tafID: UUID, _ again: TafsCloud.ConnectAgain) async {
        connectedAgain[tafID] = nil
        let connected = grants.first { $0.id == again.grant }?.connected == true
        // After a fresh sign-in, the page says which account it went to and which tafs use it now, when planque names it.
        await loadTafSetup(tafID, connectedAgain: connected && again.fresh ? again.grant : nil)
        let named = connected && again.fresh ? tafSetups[tafID]?.connected_again.flatMap { $0.grant == again.grant && !$0.words.isEmpty ? $0.words : nil } : nil
        if connected, let words = named ?? (again.doneWords.isEmpty ? nil : again.doneWords) { connectedAgain[tafID] = words }
    }

    /// tafs cloud's words for a taf whose connection was just connected again, by taf.
    @Published private(set) var connectedAgain: [UUID: String] = [:]

    /// Why a sign-in again from a taf's page didn't connect, by grant id.
    @Published private(set) var reconnectErrors: [String: String] = [:]
    /// Where an approval in progress is, once back from the vendor's page: "Checking the sign-in…".
    @Published private(set) var connectStep: String?

    /// A connection none of whose tools is on the live version's Card (kiff/tafs#138): left
    /// over after a version moved its Card to a fixed tool. The taf doesn't use it now, but an
    /// older version may, so going back could need it. Unknown while the Card isn't read.
    func leftOver(_ grant: PlanqueClient.Grant, of tafID: UUID) -> Bool {
        guard grant.connected, let rules = taf(tafID)?.card.rules else { return false }
        return Self.leftOver(tools: grant.request.tools.filter(\.tafs).map(\.action), onCard: rules.map(\.action))
    }

    /// Whether none of a connection's tools is among the Card's actions; never with no Card read.
    static func leftOver(tools: [String], onCard: [String]) -> Bool {
        guard !onCard.isEmpty else { return false }
        return !tools.contains { onCard.contains($0) }
    }

    /// Reads the grants. A read asks for no Face ID; it is signed so planque shows them only
    /// to the enrolled phone. It signs with its own signer and never touches
    /// `planque.signer`: it runs whenever the app comes back to the front, which is also
    /// when the owner returns from the vendor's sign-in, mid-way through a Face ID step that
    /// still needs its signer to confirm the sign-in.
    /// Reads the account's connections (planque's grants) again. True when the read went through: a caller that signs from them
    /// (a re-pairing's carried list) needs to know they're live.
    @discardableResult
    func refreshConnections() async -> Bool {
        let gen = accountGeneration
        // Not only a device set up with planque: a second one of the account's reads them too, as Android does (`planqueReads`).
        guard mode == .kiff, sessionHasKey, let tenant = kiffTenant else { return false }
        let wasReading = planqueReads
        await loadDeviceID()
        guard gen == accountGeneration else { return false }
        let signer = self.signer
        planque.tenant = tenant
        let cards = Set(setupThread.components.map(\.component).filter { $0.type == .approval }.map(\.id))
        let list: [PlanqueClient.Grant]
        do {
            list = try await planque.grants(signedBy: { try signer.signConfirmed($0) })
        } catch let error as PlanqueClient.PlanqueError where !planqueReady && Self.notListedHere(error) {
            // planque doesn't list them to this device (or KIFF named no device to sign as): Connect apps' line says where to
            // start, never an error.
            if gen == accountGeneration { planqueReadFor = nil; connectionsReadError = nil }
            return false
        } catch {
            if gen == accountGeneration { connectionsReadError = error.localizedDescription }
            return false
        }
        guard gen == accountGeneration else { return false }
        grants = list
        planqueReadFor = tenant
        grantsReadFor.formUnion(cards)
        connectionsReadError = nil
        // Account and Connect apps read the Chromes as they open, and a read before planque listed to this device gets
        // nothing: the first time it does, they're read, so Pair a Chrome shows (as Android's `refreshConnections`).
        if !wasReading, chromes == nil { await refreshChromes() }
        return true
    }

    /// planque's answers to a device it doesn't list the account's connections to: unknown (401, 403), no account (404), or no
    /// device id from KIFF to sign as. As Android's `refreshConnections`.
    nonisolated static func notListedHere(_ error: PlanqueClient.PlanqueError) -> Bool {
        switch error {
        case .server(let status, _, _): return [401, 403, 404].contains(status)
        case .noDevice: return true
        default: return false
        }
    }

    /// Why the last read of the connections failed, for a line that says so; nil once one goes through.
    private(set) var connectionsReadError: String?

    /// Reads this device's id in KIFF once per sign-in, so each signature planque gets
    /// names the device and planque asks KIFF about it (kiff/planque#10): any of the
    /// owner's devices then connects tools, not only the first phone. Unread (an older
    /// KIFF, no network), planque checks the key this phone enrolled with, as before.
    private func loadDeviceID() async {
        guard planque.deviceID == nil, mode == .kiff, sessionHasKey else { return }
        let gen = accountGeneration
        guard let id = try? await kiff.thisDeviceID(), gen == accountGeneration else { return }
        planque.deviceID = id
    }

    /// Sets this phone up with planque for `tenant`, as `startSetup` does before Coach's tools: one Face ID named as
    /// Coach's tools are (`tafs.setup.v1`), the approval key given to KIFF if this session has none, then the enrolment.
    /// False, with `lastError` set when it can say why, when the person declines or a step fails.
    private func enrolThisPhone(tenant: String) async -> Bool {
        let gen = accountGeneration
        do {
            _ = try await signer.sign(Data("tafs.setup.v1|\(tenant)".utf8),
                                      reason: PromptReason.pick(Words.Coach.Prompt.connectTools, mac: Words.Coach.Prompt.connectToolsMac), grants: true)
        } catch {
            quietStop = ApprovalReadiness.notApproved(error, kind: Biometry.kind)
            return false
        }
        guard gen == accountGeneration else { return false }
        let signer = self.signer
        kiff.tenant = tenant
        kiff.setupSigner = { try signer.signConfirmed($0) }
        planque.tenant = tenant
        planque.signer = { try signer.signConfirmed($0) }
        defer { kiff.setupSigner = nil; planque.signer = nil }
        if !sessionHasApprovalKey { await registerApprovalKey() }
        guard gen == accountGeneration else { return false }
        return await enrolPlanque(tenant: tenant, gen: gen)
    }

    /// Enrols this phone with planque and hands it a fresh connector key, as a step the
    /// owner just confirmed with Face ID: the caller has set `kiff.setupSigner` and
    /// `planque.signer`. Sets `lastError` and returns false when it can't.
    private func enrolPlanque(tenant: String, gen: Int, retried: Bool = false) async -> Bool {
        // planque's enrolled connector key, while KIFF still takes it, is kept: asked first with no key, it
        // answers `kept`, and no key is minted that would only be left live in KIFF (a phone can't revoke
        // a connector key). A key is minted only when planque says it needs one (`409 needs_key`). A 2xx that
        // doesn't say `kept` mints nothing either, and isn't taken as set up: it may mean planque has this phone
        // but no key, so it stops and says so, as the desktops do, until planque says what it means. Any other
        // answer (not reached, a 5xx, a refused signature, a 400 for a body it couldn't read) mints nothing: a
        // second enrolment would likely fail too and leave the key live. It says why, and the next Start asks again.
        do {
            // Enrolment is one of planque's routine routes: in a window, or under the approval key, as every other one is.
            let standing = try await routineInWindow { try await planque.enrol(deviceKey: signer.publicKeyDER, connectorKey: nil) }
            guard gen == accountGeneration else { return false }
            guard standing.kept == true else {
                lastError = Words.Coach.connectingFailed
                return false
            }
            planqueSetUp(for: tenant)
            return true
        } catch PlanqueClient.PlanqueError.needsKey {
        } catch PlanqueClient.PlanqueError.server(403, _, _) where planque.lastRefusalCode == KIFFClient.windowRequired && !sessionHasApprovalKey && !retried {
            // planque takes an enrolment only in a window now, and only the approval key opens one. It's registered once
            // more and the enrolment asked once more with it; still none, the phone says what's missing and asks nothing again.
            await registerApprovalKey()
            guard gen == accountGeneration else { return false }
            guard sessionHasApprovalKey else {
                lastError = approvalViewOnly ? approvalKeyLostWords
                    : noApprovalKeyHere ? Words.Approval.addFaceIdFirst(device: "\(ThisDevice.kind)") : approvalKeyRefused()
                return false
            }
            return await enrolPlanque(tenant: tenant, gen: gen, retried: true)
        } catch PlanqueClient.PlanqueError.server(409, _, _) where planque.lastRefusalCode == nil {
            // A code-less 409 is an older planque's other device; a coded one (a replayed signature, a changed
            // enrolment) says why below, never "another device".
            lastError = Words.Coach.connectOtherDevice
            return false
        } catch {
            lastError = Words.Coach.connectingNotSetUp(why: "\(error.localizedDescription)")
            return false
        }
        guard gen == accountGeneration else { return false }
        do {
            let key = try await kiff.mintConnectorKey()
            guard gen == accountGeneration else { return false }
            _ = try await routineInWindow { try await planque.enrol(deviceKey: signer.publicKeyDER, connectorKey: key) }
        } catch KIFFClient.KIFFError.server(403, _, _) {
            lastError = Words.Coach.connectAdminOnly
            return false
        } catch PlanqueClient.PlanqueError.server(409, _, _) where planque.lastRefusalCode == nil {
            // A code-less 409 is an older planque's other device; a coded one (a replayed signature, a changed
            // enrolment) says why below, never "another device".
            lastError = Words.Coach.connectOtherDevice
            return false
        } catch {
            lastError = Words.Coach.connectingNotSetUp(why: "\(error.localizedDescription)")
            return false
        }
        guard gen == accountGeneration else { return false }
        planqueSetUp(for: tenant)
        return true
    }

    /// An approval in the setup chat (contract 4, as amended on kiff/agents#91): one Face
    /// ID each. For a grant not yet connected, it approves planque's grant, then the owner
    /// signs in on the vendor's own page and the phone confirms the sign-in with the code
    /// it brought back. For a connected grant, it confirms the taf's draft: KIFF takes a
    /// Card only for a tool that is connected, so a draft comes only after its grant.
    /// Returns the grant, or nil with `lastError`.
    /// `shown` is the grant's digest as the owner's screen showed it, and `shownDraft` the
    /// draft's version: Face ID signs exactly that (kiff/tafs#115). Terms that changed since
    /// are put on screen and not signed, and the owner approves again; nothing shown, nothing
    /// signed.
    /// `again`: sign in again (gap 13). A connected grant goes through its vendor's sign-in again,
    /// kept apart by planque until this phone confirms it.
    /// `ask`: a computer asked this phone for this approve. It then goes as the ask's own bytes, naming the ask, signed with
    /// the approval key and never in a window, and only while this phone's own approve body is the ask's, byte for byte.
    func connect(grantID: String, shown: String?, draftID: String? = nil, shownDraft: String? = nil, again: Bool = false,
                 fresh: Bool = false, freshMoves: [FreshMove]? = nil, ask: Ask? = nil) async -> PlanqueClient.Grant? {
        guard sessionHasKey, let tenant = kiffTenant else {
            lastError = Words.Connect.startConnectedToolsFirst(device: "\(ThisDevice.kind)")
            return nil
        }
        quietStop = nil
        notApprovable = false
        guard connecting == nil else {
            quietStop = Words.Connect.anotherApproval
            return nil
        }
        connecting = grantID
        vendorSignedIn = false
        defer { connecting = nil }
        // Coach talks first with no Face ID and enrols nothing (tafs#3074), so a vendor's sign-in can be the account's
        // first step on this phone, or come after it last enrolled for another account. Connect apps offers no other
        // way in before a taf exists, so this phone is set up here, as Coach's tools set it up, and the sign-in goes on.
        // A declined Face ID stops quietly (`quietStop`), as any declined step does; a failure says its own words.
        if !planqueReady {
            guard await enrolThisPhone(tenant: tenant) else { return nil }
        }
        let gen = accountGeneration
        let signer = self.signer
        planque.tenant = tenant
        planque.signer = { try signer.signConfirmed($0) }
        kiff.tenant = tenant
        defer { planque.signer = nil; kiff.setupSigner = nil }

        // What the owner approves, read as it is now.
        let grant: PlanqueClient.Grant
        var draft: KIFFClient.AgentDraft?
        do {
            // A computer's ask is read by the digest drawn for it (kiff/planque#1010), in the words that digest is of: planque's
            // list is in this phone's language, whose digest isn't the one drawn when the computer asked in another.
            let read: PlanqueClient.Grant?
            if ask != nil, let shown {
                read = try await planque.grant(grantID, digest: shown, signedBy: { try signer.signConfirmed($0) })
            } else {
                read = try await planque.grants().first(where: { $0.id == grantID })
            }
            guard let found = read else {
                lastError = Words.Connect.noSuchConnection
                return nil
            }
            grant = found
            if let draftID, found.connected { draft = try await kiff.draft(id: draftID) }
        } catch {
            lastError = Words.Connect.approveNotRead(why: "\(error.localizedDescription)")
            return nil
        }
        // A new sign-in brings back the account's other connections: it goes only over a list read for this yes and drawn
        // (`freshMoves`), whichever way it came in. One never read sends nothing; what was shown is out of date, and a sheet
        // then reads the list and draws it. Read with none served, it goes on with no hash.
        // A computer's ask is a new sign-in this phone signs only over a list it drew for that ask (`.fresh`): with none, its
        // own words, before any other check.
        if ask != nil, fresh || grant.reconnectsFresh, freshMoves == nil {
            lastError = Words.Approval.askCantApproveHere
            return nil
        }
        if fresh || grant.reconnectsFresh, freshMoves == nil {
            lastError = Words.Version.outOfDateCard
            return nil
        }
        if grant.connected, !again {
            // The second approval (kiff/agents#91): the vendor is connected, and the
            // taf's Cards over its tools wait as a draft. One Face ID confirms them.
            // Nothing left to sign and no Card: nothing is approved here, and it's said so
            // ("… already connected … nothing was approved"), never "signed in", so Coach asks
            // for what it needs as a new grant (as Android). A Card confirmed already was
            // approved earlier, with its own signature: the grant as it is.
            guard let draft else {
                lastError = Self.nothingToApprove(grant.vendor)
                return nil
            }
            guard !draft.confirmed else { return grant }
            guard draft.version == shownDraft else {
                setupDrafts[draft.id] = draft
                termsChanged()
                return nil
            }
            do {
                _ = try await signer.sign(Data("tafs.cards.v1|\(tenant)|\(draft.id)|\(draft.version)".utf8),
                                          reason: Words.Connect.Prompt.giveCard(agent: "\(promptTaf(draft.agentID, label: draft.label))"), grants: true)
            } catch {
                quietStop = ApprovalReadiness.notApproved(error, kind: Biometry.kind)
                return nil
            }
            guard gen == accountGeneration else { return nil }
            kiff.setupSigner = { try signer.signConfirmed($0) }
            // The person's kinds go with it, in the body the approval key signs (kiff/cloud k4 › the setup's one approval).
            let kinds = kindsToSign(draft.id, version: draft.version)
            do {
                _ = try await kiff.confirmDraft(id: draft.id, version: draft.version, kinds: kinds)
            } catch {
                lastError = Words.Connect.cardsNotIssued(why: "\(error.localizedDescription)")
                if kinds != nil { await readKindsAgain(draft.id, version: draft.version) }
                return nil
            }
            await keepKIFFAlerts(tenant: tenant, gen: gen)
            return grant
        }
        // A grant its vendor signed out (needs_reconnect) is approved and signed in again, as a new one is.
        // A connected one signs in again in place (gap 13): planque keeps the sign-in in use until
        // this phone confirms the new one.
        guard ["pending", "approved", "signed_in", "needs_reconnect"].contains(grant.status) || (again && grant.connected) else {
            failureIsTheRequests = grant.status == "failed"
            notApprovable = true
            // planque's words for the grant's state, in the person's language, else the app's own "Not connected": never its
            // `reason` or status code, which are English, for the log.
            lastError = grant.statusWords.flatMap { $0.trimmingCharacters(in: .whitespaces).isEmpty ? nil : $0 } ?? Words.Coach.Shape.notConnected
            return nil
        }
        guard grant.digestMatches else {
            lastError = PlanqueClient.PlanqueError.digestMismatch.errorDescription
            return nil
        }
        guard grant.digest == shown else {
            if let i = grants.firstIndex(where: { $0.id == grant.id }) { grants[i] = grant } else { grants.append(grant) }
            termsChanged()
            return nil
        }
        // Asked by a computer: only what this phone would send itself, byte for byte, with its approval key (KIFF closes the ask
        // on no other). An approve: a request still pending, its body this phone's own. A new sign-in: a grant that waits on
        // one, never again in place, its approve body this phone's own and its list's hash this phone's own over the list it
        // drew for that ask (`freshMoves`), as Android's `askedOut`. Anything else is never signed.
        if let ask {
            let mine: Bool
            if fresh || grant.reconnectsFresh {
                if !again, grant.status == "needs_reconnect" || grant.reconnectsFresh, let moves = freshMoves, !moves.isEmpty,
                   let parts = Asks.freshParts(ask.body) {
                    mine = (try? PlanqueClient.askedApproveBody(grant)) == parts.approve && FreshMoves.sha256(moves) == parts.with
                } else {
                    mine = false
                }
            } else {
                mine = !again && grant.status == "pending" && (try? PlanqueClient.askedApproveBody(grant)) == Data(ask.body.utf8)
            }
            guard sessionHasApprovalKey, mine else {
                termsChanged()
                return nil
            }
        }
        // A connection with a profile is approved only with KIFF's words for it shown.
        let words = shownWords(for: grant)
        if grant.profile != nil, words == nil {
            lastError = PlanqueClient.PlanqueError.wordsUnread.errorDescription
            return nil
        }

        let connectMessage = Data("tafs.connect.v1|\(tenant)|\(grant.id)|\(grant.digest)".utf8)
        let reason = connectPrompt(grant)
        let confirmConnect: @MainActor () async throws -> Void = { _ = try await signer.sign(connectMessage, reason: reason, grants: true) }
        // A window held from before is closed first, so this connection's own Face ID opens its own (as Android's).
        if windowAvailable, kiff.window != nil { await closeWindow() }
        do {
            try await confirmConnect()
        } catch {
            quietStop = ApprovalReadiness.notApproved(error, kind: Biometry.kind)
            return nil
        }
        guard gen == accountGeneration else { return nil }

        // That Face ID opens KIFF's approval window with the approval key (kiff/tafs#494), so planque's approve and
        // confirm go as a tap in it (v2, with the window's id), never as a windowless v1. With no approval key, during
        // a drive, or with a KIFF without windows (404, 405), they go as before. Any other refusal of the open
        // stops here, with nothing sent to planque. The connection's window is closed when it ends.
        var windowed = false
        // An asked approve never opens a window: KIFF closes the ask only on the approval key's signature.
        if windowAvailable, ask == nil {
            kiff.setupSigner = { try signer.signConfirmed($0) }
            do {
                windowed = try await openWindow()
            } catch {
                lastError = Words.Connect.notConnected(why: "\(error.localizedDescription)")
                return nil
            }
            guard gen == accountGeneration else { return nil }
        }
        defer {
            useWindow(false, reconfirm: {})
            if windowed { Task { [weak self] in await self?.closeWindow() } }
        }
        /// planque's approve or confirm, in the window, as Coach's step makes its asked call: the window is on for that
        /// call alone, so the reads around it go as they always did. planque says the window ended before it did
        /// anything (a long vendor sign-in, say): a new Face ID opens a new window, and only that call is made again.
        /// An approve is never sent twice.
        func inWindow<T>(_ call: () async throws -> T) async throws -> T {
            // No window opened (a drive, a KIFF without windows): the approval key, under this connection's Face ID.
            guard windowed else { return try await withApprovalKey(call) }
            useWindow(windowed, reconfirm: confirmConnect)
            defer { useWindow(false, reconfirm: {}) }
            do {
                return try await call()
            } catch PlanqueClient.PlanqueError.windowRequired where windowed {
                kiff.window = nil
                useWindow(false, reconfirm: {})
                try await confirmConnect()
                windowed = try await openWindow()
                // KIFF no longer opens one: stop, rather than make the call again with no window.
                guard windowed else { throw PlanqueClient.PlanqueError.windowRequired }
                useWindow(windowed, reconfirm: confirmConnect)
                return try await call()
            }
        }

        let connected: PlanqueClient.Grant
        do {
            // A connection planque can't sign in again on its old account starts a new sign-in instead (`connect-fresh`),
            // which brings back every connection signed out on it: never a reconnect it would refuse first.
            // A new sign-in signs the hash of the list its sheet drew (`freshMoves`), never planque's own.
            // A computer's ask names itself, whichever it is, so KIFF closes it on this signature: a new sign-in with the hash of
            // the list this phone drew, an approve without.
            let listed = freshMoves.flatMap { $0.isEmpty ? nil : FreshMoves.sha256($0) }
            let approved = try await inWindow { () async throws -> PlanqueClient.Approved in
                if let ask { return try await planque.approveAsked(grant, ask: ask.id, words: words, withSHA256: fresh || grant.reconnectsFresh ? listed : nil) }
                if fresh || grant.reconnectsFresh { return try await planque.connectFresh(grant, words: words, withSHA256: listed) }
                return try await planque.approve(grant, words: words)
            }
            guard let signInURL = approved.signInURL else {
                // planque holds a fresh sign-in and waits for this phone to confirm it with its
                // one-use code: confirmed here, never a second sign-in, and connected only once
                // planque says so.
                if approved.status == "signed_in", let code = approved.confirmCode {
                    connectStep = Words.Coach.checkingSignIn
                    defer { connectStep = nil }
                    let confirmed = try await inWindow { try await self.confirmSignIn(grantID: grant.id, vendor: grant.vendor, code: code) }
                    await refreshConnections()
                    guard gen == accountGeneration else { return nil }
                    // planque holds the sign-in for its person's yes over the account it landed on: nothing moved yet.
                    if confirmed.freshLanded != nil { return await landedYes(grant, words: words, gen: gen, confirm: confirmConnect) }
                    guard confirmed.connected || confirmed.listed else {
                        lastError = Words.Coach.notConnected(vendor: grant.vendor)
                        return nil
                    }
                    return confirmed
                }
                // planque already holds the sign-in (contract 5): approving the tools Setup
                // chose from the vendor's list connected them, with no second sign-in.
                guard approved.status == "connected" else {
                    await refreshConnections()
                    lastError = Words.Connect.noSignInLink(vendor: grant.vendor)
                    return nil
                }
                // planque said connected: that's the answer (kiff/tafs#245). The list is read
                // again for the card, a few times while planque's own read catches up; the
                // approval counts as done either way, and is never asked for twice.
                for wait in [0, 0.5, 1.5] as [Double] {
                    if wait > 0 { try? await Task.sleep(nanoseconds: UInt64(wait * 1_000_000_000)) }
                    await refreshConnections()
                    guard gen == accountGeneration else { return nil }
                    if let done = grants.first(where: { $0.id == grant.id && $0.connected }) { return done }
                }
                return grant.marked(connected: true)
            }
            vendorSignedIn = true
            let back = try await signInAtVendor(signInURL, grantID: grant.id)
            guard let signedIn = PlanqueClient.signedIn(from: back), signedIn.grant == grant.id, signedIn.tenant == tenant else {
                lastError = Words.Connect.noConfirmationCode(vendor: "\(grant.vendor)")
                return nil
            }
            guard gen == accountGeneration else { return nil }
            // Back from the vendor: signed in only once planque says the grant is connected,
            // never because the page closed.
            connectStep = Words.Coach.checkingSignIn
            defer { connectStep = nil }
            connected = try await inWindow { try await self.confirmSignIn(grantID: grant.id, vendor: grant.vendor, code: signedIn.code) }
        } catch VendorSignIn.SignInError.cancelled {
            lastError = Words.Connect.signInClosedNothingConnected
            await refreshConnections()
            return nil
        } catch {
            lastError = Words.Connect.notConnected(why: "\(error.localizedDescription)")
            failureIsTheRequests = Self.refusesTheRequest(error)
            // planque refused a new sign-in over a list that moved since it was drawn: the sheet reads it again.
            if case .server(_, "fresh_list_changed", _)? = error as? PlanqueClient.PlanqueError { freshListMoved.insert(grant.id) }
            await refreshConnections()
            return nil
        }
        // planque holds the sign-in for its person's yes over the account it landed on: nothing moved yet.
        if connected.freshLanded != nil {
            guard gen == accountGeneration else { return nil }
            return await landedYes(grant, words: words, gen: gen, confirm: confirmConnect)
        }
        await refreshConnections()
        guard connected.connected || connected.listed else {
            lastError = Words.Coach.notConnected(vendor: grant.vendor)
            return nil
        }
        return connected
    }

    /// The account's live connections to a Connect apps entry: by the app planque names for
    /// each (its `entry`, which planque gives every grant, a vendor's own sign-in included), or
    /// the grant tafs cloud named for it.
    /// Whether this device reads the account's connections: set up with planque or listed to by it (`planqueReads`), with a
    /// session that holds its key. Without, an app's connections can't be listed here, and the detail says so.
    var readsConnections: Bool { planqueReads && sessionHasKey }

    func connections(of app: TafsCloud.ConnectApps.App) -> [PlanqueClient.Grant] {
        Self.connections(of: app, in: grants)
    }

    static func connections(of app: TafsCloud.ConnectApps.App, in grants: [PlanqueClient.Grant]) -> [PlanqueClient.Grant] {
        // Through any of the app's routes (one row per app): its entries and every route's grant.
        let entries = Set([app.entry] + app.routes.map(\.entry))
        let ids = Set(app.grants)
        return grants.filter { (($0.entry.map(entries.contains) ?? false) || ids.contains($0.id)) && !["disconnected", "failed"].contains($0.status) }
    }

    /// Whether an app's row in Connect apps opens its connections: when tafs cloud says it's connected,
    /// or whenever this device holds one of its connections, such as a sign-in whose card was declined
    /// (`listed`), so Disconnect is in reach. `connected` keeps its meaning: a `listed` grant gives no taf
    /// access, and the app still offers Connect.
    static func opensConnections(_ app: TafsCloud.ConnectApps.App, in grants: [PlanqueClient.Grant]) -> Bool {
        app.connected || !connections(of: app, in: grants).isEmpty
    }

    /// An app's connections for one taf, under its name (the owner's Connect apps ask): the
    /// heading, and its connections in planque's order.
    struct ConnectionGroup: Identifiable, Equatable {
        /// The KIFF agent that asked for them.
        let id: String
        let taf: String
        var grants: [PlanqueClient.Grant]
    }

    /// An app's connections grouped by the taf each was set up for. Tafs with one needing
    /// attention (waiting on its sign-in, signed out, or a failed last call) come first, then
    /// the rest by name. Then the removed tafs', only those whose agent tafs cloud names as
    /// removed (`removed_tafs`). Those with no taf this app can name come last: a taf missing
    /// from this person's list isn't proof it was removed (one they don't see, an agent that
    /// isn't a taf), so only the server's word puts a connection under removed.
    ///
    /// Where tafs cloud places a connection under a taf (`connections`, sent with this device's signed grants read), its name
    /// for that taf heads the section; a connection it doesn't place (a request nobody answered yet, or a kept sign-in, which it
    /// doesn't count as live) joins its taf's section, under tafs cloud's name for that taf, whatever this device calls it or even
    /// when it names none; only a taf tafs cloud places nothing of goes by this device's name. So a taf's connections are never
    /// split, its name doesn't hang on which connection comes first, and needs-you still comes first.
    func connectionGroups(of app: TafsCloud.ConnectApps.App) -> (tafs: [ConnectionGroup], removed: [PlanqueClient.Grant], others: [PlanqueClient.Grant]) {
        let grants = connections(of: app)
        return Self.connectionGroups(grants, taf: Self.tafNames(app, grants, device: { self.tafOf($0) }),
                                     removed: Set((connectApps?.removedTafs ?? []).map(\.agent)),
                                     attention: { $0.waitingSignIn || $0.needsReconnect || self.lastFailure($0) != nil })
    }

    /// The taf name each connection goes under: tafs cloud's for one it placed, then tafs cloud's for its taf (by agent) for one
    /// it didn't place (an unanswered request, a kept sign-in), then this device's.
    static func tafNames(_ app: TafsCloud.ConnectApps.App, _ grants: [PlanqueClient.Grant],
                         device: @escaping (PlanqueClient.Grant) -> String?) -> (PlanqueClient.Grant) -> String? {
        let placed = placedTafs(app)
        var byAgent: [String: String] = [:]
        // A grant with no agent (planque sent none) names no taf for another: never pooled under "".
        for g in grants where !g.request.agent.isEmpty { if let name = placed[g.id], byAgent[g.request.agent] == nil { byAgent[g.request.agent] = name } }
        return { placed[$0.id] ?? ($0.request.agent.isEmpty ? nil : byAgent[$0.request.agent]) ?? device($0) }
    }

    /// tafs cloud's taf name for each connection it placed (`connections`), by grant; empty when it sent none.
    static func placedTafs(_ app: TafsCloud.ConnectApps.App) -> [String: String] {
        var out: [String: String] = [:]
        for c in app.connections ?? [] where !c.tafName.isEmpty { out[c.grant] = c.tafName }
        return out
    }

    static func connectionGroups(_ grants: [PlanqueClient.Grant], taf: (PlanqueClient.Grant) -> String?, removed removedAgents: Set<String> = [],
                                 attention: (PlanqueClient.Grant) -> Bool) -> (tafs: [ConnectionGroup], removed: [PlanqueClient.Grant], others: [PlanqueClient.Grant]) {
        var groups: [ConnectionGroup] = []
        var removed: [PlanqueClient.Grant] = []
        var others: [PlanqueClient.Grant] = []
        for g in grants {
            guard let name = taf(g) else {
                if removedAgents.contains(g.request.agent) { removed.append(g) } else { others.append(g) }
                continue
            }
            // Grouped by its taf's agent; one with no agent is its own group, never pooled with another under "".
            let key = g.request.agent.isEmpty ? "grant:" + g.id : g.request.agent
            if let i = groups.firstIndex(where: { $0.id == key }) {
                groups[i].grants.append(g)
            } else {
                groups.append(ConnectionGroup(id: key, taf: name, grants: [g]))
            }
        }
        let needs = Set(groups.filter { $0.grants.contains(where: attention) }.map(\.id))
        groups.sort { a, b in
            let (x, y) = (needs.contains(a.id), needs.contains(b.id))
            if x != y { return x }
            let order = a.taf.localizedCaseInsensitiveCompare(b.taf)
            return order == .orderedSame ? a.id < b.id : order == .orderedAscending
        }
        return (groups, removed, others)
    }

    /// What tafs cloud says of each removed taf's connection (`removed_tafs[].grants`), by grant:
    /// listed with the tafs whose Cards still use it, or not listed (its reads failed, or no
    /// signed read), and then nothing is cleared.
    var removedListed: [String: TafsCloud.ConnectApps.RemovedGrant] {
        Self.removedListed(connectApps?.removedTafs ?? [])
    }

    static func removedListed(_ removed: [TafsCloud.ConnectApps.RemovedTaf]) -> [String: TafsCloud.ConnectApps.RemovedGrant] {
        Dictionary(removed.flatMap { $0.grants ?? [] }.map { ($0.grant, $0) }, uniquingKeysWith: { first, _ in first })
    }

    /// Which of `ids` Clear ends and which it keeps: only a connection tafs cloud lists as a
    /// removed taf's, never one whose taf the phone merely can't see. Which to keep is tafs
    /// cloud's word too: one a live taf's Card still uses (`used_by`) is kept, for those tafs.
    static func clearPlan(_ ids: [String], grants: [PlanqueClient.Grant], listed: [String: TafsCloud.ConnectApps.RemovedGrant])
        -> (ending: [PlanqueClient.Grant], keptFor: [[TafsCloud.ConnectApps.UsedBy]]) {
        let asked = grants.filter { ids.contains($0.id) && listed[$0.id] != nil }
        let keptFor = asked.compactMap { g in listed[g.id].flatMap { $0.usedBy.isEmpty ? nil : $0.usedBy } }
        return (asked.filter { listed[$0.id]?.usedBy.isEmpty == true }, keptFor)
    }

    /// Clears the connections of tafs removed since, from Connect apps (the owner's ask): one
    /// confirmation, one Face ID, then the device key signs each disconnect, as removing a taf
    /// does. Only the ones tafs cloud lists, and one a live taf's Card still uses is kept, with
    /// the line naming that taf.
    @discardableResult
    func clearRemovedConnections(_ ids: [String]) async -> Bool {
        let plan = Self.clearPlan(ids, grants: grants, listed: removedListed)
        let asked = plan.ending.count + plan.keptFor.count
        guard mode == .kiff, planqueReads, sessionHasKey, let tenant = kiffTenant, asked > 0, !clearingRemoved else { return false }
        let keptNames = plan.keptFor.flatMap { $0 }.map(\.name)
        guard !plan.ending.isEmpty else {
            clearNote = ConnectionGroupWords.cleared(done: 0, kept: plan.keptFor.count, keptFor: keptNames, left: 0)
            return true
        }
        let gen = accountGeneration
        clearingRemoved = true
        clearNote = nil
        defer { if gen == accountGeneration { clearingRemoved = false } }
        guard await setUpForWrite(tenant: tenant), gen == accountGeneration else { return false }
        do {
            _ = try await signer.sign(Data("tafs.disconnect.v1|\(tenant)|\(plan.ending.map(\.id).joined(separator: ","))".utf8),
                                      reason: ConnectionGroupWords.clearTitle(plan.ending.count))
        } catch {
            if gen == accountGeneration { clearNote = Words.Common.notDoneUnconfirmed }
            return false
        }
        guard gen == accountGeneration else { return false }
        let signer = self.signer
        planque.tenant = tenant
        planque.signer = { try signer.signConfirmed($0) }
        defer { planque.signer = nil }
        var left = 0
        for g in plan.ending {
            guard gen == accountGeneration else { return false }
            do { _ = try await planque.disconnect(grantID: g.id) } catch { left += 1 }
        }
        await refreshConnections()
        if gen == accountGeneration {
            clearNote = ConnectionGroupWords.cleared(done: plan.ending.count - left, kept: plan.keptFor.count, keptFor: keptNames, left: left)
        }
        return left == 0
    }

    /// The taf a connection was set up for, by name; nil when this app can't name it: removed,
    /// one this person doesn't see, or an agent that isn't a taf. Never proof it was removed.
    func tafOf(_ grant: PlanqueClient.Grant) -> String? {
        guard let t = holderIDs[grant.request.agent].flatMap({ taf($0) }), t.state != .revoked else { return nil }
        return t.name
    }

    /// The other tafs whose live Card has a rule on one of its tools, as a warning above
    /// Disconnect; nil when none.
    func alsoOnCards(_ grant: PlanqueClient.Grant) -> String? {
        let names = alsoStops(grant)
        guard !names.isEmpty else { return nil }
        return names.count == 1 ? Words.Connect.Apps.alsoOnOne(owner: names[0]) : Words.Connect.Apps.alsoOnMany(tafs: Words.list(names))
    }

    /// The other tafs whose Card draws on a connection's tools: disconnecting it stops them too.
    func alsoStops(_ grant: PlanqueClient.Grant) -> [String] {
        tafsUsing(grant, except: grant.request.agent).map(\.name)
    }

    /// The tafs that use a connection: a live Card rule, or a tool, on one of the actions it
    /// connects. KIFF's tools are the account's, so a taf can draw on a connection another taf
    /// asked for; `agent` leaves out the one being removed.
    func tafsUsing(_ grant: PlanqueClient.Grant, except agent: String? = nil) -> [Taf] {
        let actions = Set(grant.tools ?? grant.request.tools.filter(\.tafs).map(\.action))
        guard !actions.isEmpty else { return [] }
        let skip = agent.flatMap { holderIDs[$0] }
        return tafs.filter { t in
            t.id != skip && t.state != .revoked && !t.card.revoked
                && (t.card.rules.contains { actions.contains($0.action) } || t.tools.contains { actions.contains($0) })
        }
    }

    /// Disconnects a vendor: planque removes its tools from KIFF and revokes the sign-in at
    /// the vendor. Asks for Face ID.
    func disconnect(grantID: String) async -> Bool {
        guard planqueReads, sessionHasKey, let tenant = kiffTenant, let grant = grants.first(where: { $0.id == grantID }) else { return false }
        let gen = accountGeneration
        guard await setUpForWrite(tenant: tenant), gen == accountGeneration else { return false }
        do {
            _ = try await signer.sign(Data("tafs.disconnect.v1|\(tenant)|\(grantID)".utf8), reason: DisconnectWords.title(grant.vendor, taf: tafOf(grant), alsoStops: alsoStops(grant)))
        } catch { return false }
        guard gen == accountGeneration else { return false }
        let signer = self.signer
        planque.tenant = tenant
        planque.signer = { try signer.signConfirmed($0) }
        // Connect apps' row says it's being removed until planque answered and the list was read again.
        removingGrants.insert(grantID)
        defer { planque.signer = nil; removingGrants.remove(grantID) }
        do {
            _ = try await planque.disconnect(grantID: grantID)
        } catch {
            fail(Words.Connect.notDisconnected(why: "\(error.localizedDescription)"), from: .disconnect)
            // planque may have ended it before its answer was lost (a timeout, a dropped connection): read again, so no
            // screen goes on saying Connected about a connection planque has ended.
            await readConnectionsAgain(gen)
            return false
        }
        await readConnectionsAgain(gen)
        return true
    }

    /// The connections and Connect apps' list read again after a removal, whatever planque answered: both say Connected
    /// from what they last read, and planque may have ended the grant even when its answer didn't come back.
    private func readConnectionsAgain(_ gen: Int) async {
        await refreshConnections()
        guard gen == accountGeneration else { return }
        if connectApps != nil { await loadConnectApps() }
    }

    /// The connections being removed now (`disconnect`), from Face ID until planque answered and Connect
    /// apps was read again.
    @Published private(set) var removingGrants: Set<String> = []

    // MARK: Setup (kiff/agents#91)

    /// The account's Setup on tafs cloud, once started.
    @Published private(set) var setupTaf: TafsCloud.CloudTaf?
    /// Setup's thread: messages and components.
    @Published private(set) var setupThread = SetupThread() {
        didSet {
            // A card answered here is the thread's once it holds the answer.
            let held = Set(setupThread.components.filter { $0.answer != nil }.map(\.ref))
            if !answered.isDisjoint(with: held) { answered.subtract(held) }
            // A card Coach sends again under the same ref with other words (the updated rules' confirm, say) is a new ask:
            // it opens to be answered, not drawn as taken until the chat is reopened. Sent again unchanged, it stays taken.
            if !answered.isEmpty {
                let before = Dictionary(oldValue.components.map { ($0.ref, $0.component) }, uniquingKeysWith: { _, last in last })
                let asksAgain = setupThread.components.filter { shown in
                    shown.answer == nil && answered.contains(shown.ref) && before[shown.ref].map { $0 != shown.component } == true
                }.map(\.ref)
                if !asksAgain.isEmpty { answered.subtract(asksAgain) }
            }
            followHandOvers()
        }
    }
    @Published private(set) var setupSending = false
    @Published private(set) var startingSetup = false
    @Published var setupError: String?
    /// Coach's refusal for want of a plan, kept while it's Coach's line (`setupPlanPrompt`, kiff/tafs#2190).
    @Published var setupPlanNeeded: String?
    /// The drafts Setup's approvals name, read from KIFF so the owner sees the Cards.
    @Published private(set) var setupDrafts: [String: KIFFClient.AgentDraft] = [:] {
        didSet { noteDraftsChanged(from: oldValue) }
    }

    /// The drafts whose Cards changed on a card already drawn (a newer version read with other lines): for `draftChangedHold`
    /// the card's Approve is held and it says it changed, so nobody signs lines they saw for less than a moment, as Android
    /// and Windows. Each change is stamped, and only its own end lifts the hold.
    @Published private(set) var draftsChanged: [String: Int] = [:]
    private var draftChangeStamp = 0
    static let draftChangedHold: TimeInterval = 3

    private func noteDraftsChanged(from old: [String: KIFFClient.AgentDraft]) {
        // Drafts let go (an account change) take their hold with them.
        if draftsChanged.keys.contains(where: { setupDrafts[$0] == nil }) { draftsChanged = draftsChanged.filter { setupDrafts[$0.key] != nil } }
        for (id, now) in setupDrafts {
            // What's drawn is the Cards' lines and KIFF's own (`mayDo`): either moving is a change under the person's eyes.
            guard let before = old[id], before.version != now.version, before.cards != now.cards || before.mayDo != now.mayDo else { continue }
            draftChangeStamp += 1
            let stamp = draftChangeStamp
            draftsChanged[id] = stamp
            Task { @MainActor [weak self] in
                try? await Task.sleep(nanoseconds: UInt64(Self.draftChangedHold * 1_000_000_000))
                if self?.draftsChanged[id] == stamp { self?.draftsChanged[id] = nil }
            }
        }
    }

    /// The tafs whose change card's draft moved while it was drawn (the dial read again at another draft version with other
    /// lines): its yes waits `draftChangedHold`, and it says so, as Windows holds a change's card. Stamped as `draftsChanged`.
    @Published private(set) var knobsChanged: [UUID: Int] = [:]

    private func noteKnobChanged(_ taf: UUID, from before: TafsCloud.Knob.Draft?, to now: TafsCloud.Knob.Draft?) {
        guard let before, let now, before.version != now.version, before != now else { return }
        draftChangeStamp += 1
        let stamp = draftChangeStamp
        knobsChanged[taf] = stamp
        Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(Self.draftChangedHold * 1_000_000_000))
            if self?.knobsChanged[taf] == stamp { self?.knobsChanged[taf] = nil }
        }
    }

    /// Whether this card's lines changed a moment ago under the person's eyes: its Approve waits, and it says so.
    func draftChanged(_ c: SetupComponent) -> Bool {
        c.draft.map { draftsChanged[$0] != nil } ?? false
    }
    /// Why KIFF's draft of a card's Card couldn't be read, by draft id: KIFF's reason, for the card.
    @Published private(set) var setupDraftErrors: [String: String] = [:]
    /// The kinds the person picked on a setup approval ("It only reads"), by the draft's version (`kindPicksKey`), then
    /// action. Kept only for that version: a changed Card asks again. Signed only with the Card's confirm.
    @Published private(set) var kindPicks: [String: [String: ToolKind]] = [:]
    /// The draft as KIFF shows it with those picks (`KIFFClient.draft(id:kinds:)`): its "You said…" lines are what the
    /// approval draws, and its Cards' `kinds_said` are what the confirm is held to. By the same key.
    @Published private(set) var kindPreviews: [String: KIFFClient.AgentDraft] = [:]
    /// Why a pick couldn't be shown with KIFF's lines (KIFF's words): the pick is dropped, never signed unshown.
    @Published private(set) var kindPickWhy: [String: String] = [:]
    nonisolated static func kindPicksKey(_ draft: KIFFClient.AgentDraft) -> String { kindPicksKey(draft.id, version: draft.version) }
    nonisolated static func kindPicksKey(_ id: String, version: String) -> String { id + "@" + version }

    /// Setup's read Card for each connection's re-ask of its reads (planque's `setup_reads_ask`), by grant, as KIFF previews
    /// it with no pick: a one-Card draft keyed `reask:<grant>` at the re-ask's digest. As Android's `reaskCards`.
    @Published private(set) var reaskCards: [String: KIFFClient.AgentDraft] = [:]
    /// Each re-ask's picks key (`reask:<grant>@<digest>`) to its grant and re-ask: what a pick's preview is read for.
    private var reaskAsks: [String: (grant: String, ask: PlanqueClient.Grant.SetupReadsAsk)] = [:]

    /// Reads Setup's read Card for `grant`'s re-ask from KIFF's preview: the approval card draws it, and offers "It only
    /// reads" only where KIFF's answer does. Kept only for the same account; a read that fails leaves the card reading.
    func loadReask(_ grant: PlanqueClient.Grant) async {
        guard let ask = grant.reask else { return }
        let gen = accountGeneration
        guard let read = try? await kiff.setupReadsPreview(grant: grant.id, ask: ask), gen == accountGeneration else { return }
        reaskAsks[Self.kindPicksKey(read)] = (grant.id, ask)
        reaskCards[grant.id] = read
    }

    /// The re-ask a card approves: on a card with no draft, its connection's re-ask, if planque holds one.
    func reask(for component: SetupComponent) -> PlanqueClient.Grant.SetupReadsAsk? {
        guard component.draft == nil, let id = component.grant else { return nil }
        return grants.first { $0.id == id }?.reask
    }

    /// The person's picks on a setup approval: kept, then KIFF's preview of the draft with them is read, so the lines drawn
    /// and signed are KIFF's. No picks: the draft as it is.
    /// Only a pick KIFF offers for its grant is kept (`kind_choices`, as `ToolKinds.rows` keeps them), so one it doesn't serve
    /// is never previewed or signed, whatever was asked (`servedPicks`). KIFF checks again at issue.
    func pickKinds(_ asked: [String: ToolKind], for draft: KIFFClient.AgentDraft) {
        let picks = Self.servedPicks(asked, in: draft)
        let key = Self.kindPicksKey(draft)
        kindPicks[key] = picks.isEmpty ? nil : picks
        kindPickWhy[key] = nil
        kindPreviews[key] = nil
        guard !picks.isEmpty else { return }
        let gen = accountGeneration
        Task { await previewKinds(id: draft.id, version: draft.version, picks: picks, gen: gen) }
    }

    private func previewKinds(id: String, version: String, picks: [String: ToolKind], gen: Int) async {
        let key = Self.kindPicksKey(id, version: version)
        do {
            // A re-ask's Card is previewed by KIFF's setup-reads route, a draft's by its own.
            let shown: KIFFClient.AgentDraft
            if let r = reaskAsks[key] {
                shown = try await kiff.setupReadsPreview(grant: r.grant, ask: r.ask, kinds: picks.mapValues(\.rawValue))
            } else {
                shown = try await kiff.draft(id: id, kinds: picks.mapValues(\.rawValue))
            }
            // Signed out, or picked again meanwhile: this answer is for nothing on screen.
            guard gen == accountGeneration, kindPicks[key] == picks else { return }
            // KIFF answered another version: the Card changed, so the pick is asked again.
            guard shown.version == version else { kindPicks[key] = nil; return }
            kindPreviews[key] = shown
        } catch {
            guard gen == accountGeneration, kindPicks[key] == picks else { return }
            kindPicks[key] = nil
            kindPickWhy[key] = error.localizedDescription
        }
    }

    /// What a setup confirm of this draft's version sends of the person's kinds: each pick, and each previewed Card's
    /// `kinds_said`. Nil with no picks, so the confirm is the one it always was. The setup card doesn't sign before the
    /// preview came (`kindsWaiting`); any other way here sends the pick with what it has, and KIFF refuses a missing digest
    /// (`read_again`), never a confirm that drops the person's word.
    func kindsToSign(_ id: String, version: String) -> KIFFClient.KindPicks? {
        let key = Self.kindPicksKey(id, version: version)
        guard let picks = kindPicks[key], !picks.isEmpty else { return nil }
        var said: [String: String] = [:]
        for card in kindPreviews[key]?.cards ?? [] { if let id = card.id, let digest = card.kindsSaid { said[id] = digest } }
        return KIFFClient.KindPicks(kinds: picks.mapValues(\.rawValue), kindsSaid: said)
    }

    /// Whether the draft read now (`drawn`) no longer serves every pick kept for this version: then the picks and their
    /// preview are dropped, so the owner picks again over what's served, and the confirm signs nothing meanwhile.
    func dropsUnservedPicks(_ id: String, version: String, drawn: KIFFClient.AgentDraft?) -> Bool {
        let key = Self.kindPicksKey(id, version: version)
        guard let stored = kindPicks[key], Self.servedPicks(stored, in: drawn) != stored else { return false }
        kindPicks[key] = nil
        kindPreviews[key] = nil
        return true
    }

    /// The picks KIFF offers for their grants in `draft` (`kind_choices`); none without the draft.
    nonisolated static func servedPicks(_ picks: [String: ToolKind], in draft: KIFFClient.AgentDraft?) -> [String: ToolKind] {
        var served: [String: [String]] = [:]
        for card in draft?.cards ?? [] { for g in card.grants ?? [] where served[g.action] == nil { served[g.action] = g.kindChoices ?? [] } }
        return picks.filter { action, kind in served[action]?.contains(kind.rawValue) == true }
    }

    /// Whether this draft's version has a pick whose KIFF preview hasn't come: its confirm waits, signed by nothing.
    func kindsWaiting(_ id: String, version: String) -> Bool {
        let key = Self.kindPicksKey(id, version: version)
        guard let picks = kindPicks[key], !picks.isEmpty else { return false }
        return kindPreviews[key] == nil
    }

    /// A confirm with picks that didn't go through: KIFF's lines may have moved since they were shown, so they're read
    /// again, and the next try signs the new ones, never the stale.
    func readKindsAgain(_ id: String, version: String) async {
        let key = Self.kindPicksKey(id, version: version)
        guard let picks = kindPicks[key], !picks.isEmpty else { return }
        kindPreviews[key] = nil
        await previewKinds(id: id, version: version, picks: picks, gen: accountGeneration)
    }
    /// Cards the owner answered on this phone, by `ShownComponent.ref`, so their buttons go
    /// quiet. Never by id alone: Coach can use an id again, and a card answered in one
    /// conversation is never answered in the next (kiff/tafs#387). A card is the thread's once
    /// it holds the answer.
    @Published private(set) var answered: Set<String> = []

    /// The card an answer for `id` is for: the one waiting under that id, since Coach can use
    /// an id again, else the latest.
    func cardRef(_ id: String) -> String {
        let shown = setupThread.components.last { $0.component.id == id && $0.answer == nil } ?? setupThread.components.last { $0.component.id == id }
        return shown?.ref ?? ShownComponent.ref(setupChat ?? "", id)
    }

    /// Whether the owner answered this card on this phone.
    func isAnswered(_ c: SetupComponent) -> Bool { answered.contains(cardRef(c.id)) }

    /// A message that didn't reach Coach: it stays in the thread, with why, to send
    /// again (kiff/tafs#58). Never lost to a failed send.
    struct UnsentMessage: Identifiable, Equatable {
        let id = UUID()
        let text: String
        let why: String
        let at: Date
        /// Not sent only because the owner wrote too many too fast.
        var busy = false
        /// Its hash when it came from the thread's steering (a `not_sent`, or what a run that's
        /// over didn't read): kept across launches only once Retry, Edit or Delete takes the
        /// row, so a restart before that shows it again.
        var settle: String? = nil
        /// Refused because of a halt, as tafs cloud says: the whole `account`, or the `taf` on
        /// its own. The bubble then offers Resume, which Retry can't stand in for.
        var halted: String? = nil
        /// The id it was sent under (`client_message_id`): Retry sends it under the same one, so a send
        /// that reached tafs cloud after all is acted on once. None for what a run never read, which
        /// Retry sends as a new message.
        var messageID: UUID? = nil
    }

    /// What a send's failure says of a halt: tafs cloud's `halted`, or nil for any other failure.
    nonisolated static func haltOf(_ error: Error) -> String? { (error as? TafsCloud.CloudError)?.halted }
    @Published private(set) var setupUnsent: [UnsentMessage] = []
    /// What the owner is typing to Coach, not sent yet (kiff/tafs#245, item 3), for each conversation (`setupBoxKey`):
    /// kept here, not in the chat's view, so closing Coach mode, opening it again or switching tabs keeps it, and
    /// another conversation opens with its own box, as Android's, Linux's and Windows'. Only Send or the owner clears
    /// one; a new account starts with none.
    @Published private(set) var setupBoxes: [String: String] = [:]
    /// A taf's own chat's box, in the same store as Coach's, by "taf:<id>": leaving its chat for another conversation and
    /// coming back finds what was typed, as Coach's does (the owner, on 1.3.7). Only Send or the owner clears it; signing
    /// out clears it with Coach's; a removed taf's goes with it.
    nonisolated static func tafBoxKey(_ tafID: UUID) -> String { "taf:" + tafID.uuidString }
    func tafDraft(_ tafID: UUID) -> String { setupBoxes[Self.tafBoxKey(tafID)] ?? "" }
    func setTafDraft(_ words: String, for tafID: UUID) { setupBoxes[Self.tafBoxKey(tafID)] = words.isEmpty ? nil : words }
    /// A message that didn't go comes back to its taf's box, before whatever was typed there since, as Coach's give-back.
    /// A send kept as Not sent under `messageID` taken back out of its chat (`sendWaiting`): it waits for the internet again.
    /// False when there's none.
    func takeBackUnsent(_ tafID: UUID, messageID: UUID, text: String) -> Bool {
        guard let i = chatStates[tafID]?.unsent.lastIndex(where: { $0.messageID == messageID && $0.text == text }) else { return false }
        chatStates[tafID]?.unsent.remove(at: i)
        return true
    }

    func giveBackTafDraft(_ words: String, to tafID: UUID) {
        guard !words.isEmpty else { return }
        let key = Self.tafBoxKey(tafID)
        setupBoxes[key] = [words, setupBoxes[key]].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: "\n")
    }
    /// The box of the conversation on screen.
    var setupDraft: String {
        get { setupBoxes[setupBoxKey] ?? "" }
        set { setupBoxes[setupBoxKey] = newValue.isEmpty ? nil : newValue }
    }
    /// The conversation on screen, as its box's key: a chat by its session; a new one, while nothing went from it, by the taf
    /// it improves (`setupNewKey`), so leaving it and starting another on the same taf finds what was typed, and another
    /// taf's never does; a new one whose first message went, its own "sending:<n>" until tafs cloud names it; before any is
    /// chosen, "latest", which goes to the newest chat once read.
    var setupBoxKey: String {
        if let setupChat { return "chat:" + setupChat }
        if setupFresh { return setupFreshSent == setupConversationGeneration ? "sending:\(setupConversationGeneration)" : setupNewKey }
        return "latest"
    }
    /// A new conversation's box before anything went from it: one for each taf it improves, and one for a plain new one.
    private var setupNewKey: String { "new:" + (setupImproving.map { "\($0.id)" } ?? "") }
    /// The new-conversation box each "sending:<n>" box came from, so words that come back go to that taf's new one.
    private var setupSendingFrom: [String: String] = [:]
    /// The same conversation, as the key its files are kept under (`chatFiles`).
    var setupFilesKey: String { Self.setupFiles + "@" + setupBoxKey }
    /// The new conversation whose first message went, by its number: its box is its own from then on.
    private var setupFreshSent: Int?
    /// Where each box went when its conversation was named or moved, so words given back to a box taken at Send follow it.
    private var setupBoxMoves: [String: String] = [:]
    /// Coach's waiting messages in the conversation on screen, in the order they were written.
    var waitingHereInCoach: [WaitingCoachMessage] {
        waitingCoach.filter { $0.account == accountGeneration && currentSetupBox($0.box) == setupBoxKey }
    }

    /// Don't send, under one of Coach's waiting messages: its words go back to its own box, ahead of what's there; nothing is sent.
    func dontSendCoach(_ id: UUID) {
        guard let i = waitingCoach.firstIndex(where: { $0.id == id }) else { return }
        let w = waitingCoach.remove(at: i)
        if w.account == accountGeneration { giveBackCoach(w) }
    }

    private func giveBackCoach(_ w: WaitingCoachMessage) {
        let key = currentSetupBox(w.box)
        setupBoxes[key] = [w.text, setupBoxes[key]].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: "\n")
    }

    /// Coach's waiting messages go, once each, in order, while the phone stays online, each to the conversation it was
    /// written in: the one on screen through its own Send, any other straight to its session (or as the new conversation it
    /// was to start), with nothing drawn on the one on screen. Lost again with no answer, it waits on, first; refused, its words
    /// go back to its own box.
    func sendWaitingCoach() async {
        // One loop at a time: a network that drops and comes back quickly would start a second, which would send the next
        // message while the first is still on its way.
        guard !sendingWaitingCoach else { return }
        sendingWaitingCoach = true
        defer { sendingWaitingCoach = false }
        while !offline, let w = waitingCoach.first {
            waitingCoach.removeFirst()
            guard w.account == accountGeneration else { continue }
            if currentSetupBox(w.box) == setupBoxKey {
                let taken = await submitSetup(w.text, messageID: w.id)
                guard w.account == accountGeneration else { return }
                if offline, let i = setupUnsent.lastIndex(where: { $0.messageID == w.id && $0.text == w.text }) {
                    setupUnsent.remove(at: i)
                    waitingCoach.insert(w, at: 0)
                    return
                }
                if !taken { giveBackCoach(w) }
                continue
            }
            guard let s = setupTaf else { giveBackCoach(w); continue }
            do {
                let sent = try await cloud.sendMessage(s.id, text: w.text, to: w.target, messageID: w.id)
                guard w.account == accountGeneration else { return }
                if w.target.newChat { moveSetupBox(from: currentSetupBox(w.box), to: "chat:" + sent.session) }
            } catch {
                guard w.account == accountGeneration else { return }
                if offline, !(error is TafsCloud.CloudError) {
                    waitingCoach.insert(w, at: 0)
                    return
                }
                giveBackCoach(w)
            }
        }
    }

    /// A box's key now, after the moves since it was taken.
    private func currentSetupBox(_ key: String) -> String {
        var key = key
        for _ in 0..<16 { guard let next = setupBoxMoves[key] else { break }; key = next }
        return key
    }
    /// The box a message goes from, taken at Send: a new conversation's first message gives it a box of its own, with its
    /// tray, so a next new conversation opens empty even while this one's message is on its way.
    func takeSetupBox() -> String {
        if setupFresh, setupFreshSent != setupConversationGeneration {
            let new = "sending:\(setupConversationGeneration)"
            setupSendingFrom[new] = setupNewKey
            mergeSetupBox(from: setupNewKey, into: new)
            setupFreshSent = setupConversationGeneration
        }
        return setupBoxKey
    }
    /// The same conversation got its name, or tafs cloud moved it: what's in its box goes with it, after what the new key
    /// holds, and later give-backs to the old key follow. Opening another conversation never moves anything.
    private func moveSetupBox(from old: String, to new: String) {
        guard old != new else { return }
        mergeSetupBox(from: old, into: new)
        setupBoxMoves[old] = new
    }
    /// Joins one box and tray into another, nothing dropped: the words first written come first.
    private func mergeSetupBox(from old: String, into new: String) {
        guard old != new else { return }
        if let words = setupBoxes[old] {
            setupBoxes[new] = [words, setupBoxes[new]].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: "\n")
            setupBoxes[old] = nil
        }
        let (oldFiles, newFiles) = (Self.setupFiles + "@" + old, Self.setupFiles + "@" + new)
        if let files = chatFiles[oldFiles] {
            chatFiles[newFiles] = files + (chatFiles[newFiles] ?? [])
            chatFiles[oldFiles] = nil
        }
    }
    /// Where words given back to `box` go: the box it is now. A new conversation left with its first message not taken
    /// can't be opened again, so its words go to the box a new conversation opens with.
    private func giveBackTarget(_ box: String) -> String {
        let now = currentSetupBox(box)
        guard now.hasPrefix("sending:"), now != setupBoxKey else { return now }
        return returnSendingBox(now)
    }
    /// A "sending:<n>" box whose conversation was left with nothing on its way and nothing named: back to the new-conversation
    /// box of the taf it was for, so its words wait where a new conversation on that taf opens.
    @discardableResult
    private func returnSendingBox(_ key: String) -> String {
        let back = setupSendingFrom[key] ?? "new:"
        moveSetupBox(from: key, to: back)
        setupSendingFrom[key] = nil
        return back
    }
    /// Leaving a new conversation whose first message went: with nothing on its way any more (refused in place, say), its
    /// box goes back to its taf's new one, since nothing would name it again. On its way, it stays apart until tafs cloud
    /// names it or its words come back.
    private func leavingSetupConversation() {
        // The first box of all, before any chat was chosen, is a new conversation's in all but name: left, it's the box
        // the next new conversation opens with, never one nothing shows again.
        if setupChat == nil, !setupFresh { moveSetupBox(from: "latest", to: "new:"); return }
        guard setupFresh, setupFreshSent == setupConversationGeneration, !setupSending else { return }
        returnSendingBox(setupBoxKey)
    }
    /// Words a send didn't take, back in the box they were written in (`box`, taken at Send), never the one on screen if
    /// it's another conversation's: before what's there, since they were written first. With their files, in its tray.
    func giveBackSetup(_ words: String, files: [PendingFile] = [], to box: String) {
        let target = giveBackTarget(box)
        if !words.isEmpty {
            setupBoxes[target] = [words, setupBoxes[target]].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: "\n")
        }
        if !files.isEmpty { chatFiles[Self.setupFiles + "@" + target] = files + (chatFiles[Self.setupFiles + "@" + target] ?? []) }
    }
    /// A new conversation left with its first message on its way, which tafs cloud took by stream: the stream's first
    /// `session` names it, and its box goes there. Nothing else of the stream is read.
    private func nameLeftSetupBox(_ box: String, from events: AsyncThrowingStream<TafsCloud.StreamEvent, Error>, gen: Int) {
        Task { [weak self] in
            do {
                for try await event in events {
                    guard case .session(let session, _, _, _, _) = event else { continue }
                    guard let self, gen == self.accountGeneration, !session.isEmpty else { return }
                    self.moveSetupBox(from: self.currentSetupBox(box), to: "chat:" + session)
                    return
                }
            } catch {}
        }
    }
    /// The recipes a new Coach conversation opens to, from tafs cloud (kiff/tafs#476); nil until
    /// read, or when they couldn't be.
    @Published var recipes: TafsCloud.Recipes?
    /// Every ready-made job, at any time: + New's gallery and the strip under the tafs list
    /// (`GET /v1/recipes/gallery`). Nil before it's read, or from a tafs cloud without it, where
    /// + New opens Coach as before.
    @Published var gallery: TafsCloud.Gallery?

    /// The person's AI-data consent, as tafs cloud keeps it; nil before it's read, or from a tafs
    /// cloud without the route (docs/accounts.md, "Your data and the AI").
    @Published private(set) var aiConsent: TafsCloud.AIConsent?
    /// The consent screen to show now: after sign-in while it isn't given, and whenever tafs cloud
    /// refuses a model turn for want of it. Not now closes it; a refused turn opens it again.
    @Published var aiConsentAsked: TafsCloud.AIConsent?
    @Published private(set) var aiConsentBusy = false
    @Published private(set) var aiConsentError: String?
    /// Not now was answered this session: the screen isn't put up again by a refresh, only by a
    /// turn tafs cloud refuses.
    private var aiConsentPutOff = false
    private var aiConsentObserver: NSObjectProtocol?

    /// Listens for tafs cloud's `ai_consent_required`, from any route, once per model.
    func watchAIConsent() {
        guard aiConsentObserver == nil else { return }
        aiConsentObserver = NotificationCenter.default.addObserver(forName: .aiConsentRequired, object: nil, queue: .main) { [weak self] note in
            guard let consent = note.object as? TafsCloud.AIConsent else { return }
            MainActor.assumeIsolated { self?.consentRequired(consent) }
        }
    }

    /// A turn was refused for want of the consent: its screen, now, whatever was put off before.
    func consentRequired(_ consent: TafsCloud.AIConsent) {
        guard mode == .kiff, consent.drawable else { return }
        aiConsent = consent
        aiConsentError = nil
        aiConsentAsked = consent
    }

    /// Reads the consent, with each refresh. Not given, its screen is put up, unless Not now was
    /// answered this session. A tafs cloud without the route leaves none, and asks nothing.
    func loadAIConsent() async {
        guard mode == .kiff else { return }
        let gen = accountGeneration
        guard let read = try? await cloud.aiConsent(), gen == accountGeneration else { return }
        aiConsent = read
        // What's new for a yes still counted at an earlier version is asked once, as a yes not given is (Android's `loadAIConsent`).
        if (!read.given && read.drawable || read.upgradeDrawable), !aiConsentPutOff, aiConsentAsked == nil { aiConsentAsked = read }
    }

    /// Allow, for the version of the words on the screen. An older screen's yes is refused by tafs
    /// cloud with the new words, which then show in its place.
    func allowAI() async {
        guard let asked = aiConsentAsked ?? aiConsent else { return }
        let gen = accountGeneration
        aiConsentBusy = true
        defer { aiConsentBusy = false }
        do {
            let given = try await cloud.allowAI(version: asked.version)
            guard gen == accountGeneration else { return }
            aiConsent = given
            aiConsentError = nil
            aiConsentAsked = nil
        } catch let e as TafsCloud.CloudError where e.status == 409 {
            guard gen == accountGeneration else { return }
            aiConsentError = e.errorDescription
            var newer = e.consent
            if newer == nil { newer = try? await cloud.aiConsent() }
            if let newer, gen == accountGeneration {
                aiConsent = newer
                aiConsentAsked = newer
            }
        } catch {
            guard gen == accountGeneration else { return }
            aiConsentError = error.localizedDescription
        }
    }

    /// Not now: the screen closes, and nothing is sent to the model. Trying Coach or a chat asks again. On what's new for a yes
    /// still counted, the yes stays as it is, and tafs cloud keeps the Not now, so what's new isn't served again for that version.
    func notNowAI() {
        let upgrade = aiConsentAsked.flatMap { $0.upgradeDrawable ? $0 : nil }
        aiConsentPutOff = true
        aiConsentAsked = nil
        aiConsentError = nil
        guard let upgrade, mode == .kiff else { return }
        let gen = accountGeneration
        Task { [weak self] in
            guard let self, let now = try? await self.cloud.aiConsentUpgradeSeen(version: upgrade.version), gen == self.accountGeneration else { return }
            self.aiConsent = now
        }
    }

    /// Withdraw, from Account: from then on, nothing this person writes reaches the model.
    func withdrawAI() async {
        let gen = accountGeneration
        aiConsentBusy = true
        defer { aiConsentBusy = false }
        do {
            let now = try await cloud.withdrawAI()
            guard gen == accountGeneration else { return }
            aiConsent = now
            aiConsentError = nil
            aiConsentPutOff = true
        } catch {
            guard gen == accountGeneration else { return }
            aiConsentError = error.localizedDescription
        }
    }

    /// A new account's consent is its own: nothing of the last one's stays.
    private func forgetAIConsent() {
        aiConsent = nil; aiConsentAsked = nil; aiConsentError = nil; aiConsentPutOff = false
    }
    /// The account's "Show suggestions" setting as tafs cloud last said it, while it's being
    /// changed, and why a change didn't go.
    @Published var suggestions: TafsCloud.Suggestions?
    @Published var suggestionsBusy = false
    @Published var suggestionsError: String?
    /// What the owner wrote while Setup works: sent once it's done (kiff/tafs#58).
    /// What waits in Coach's chat to go once Coach is done: tafs cloud holds it (docs/chat.md,
    /// `hold`), and sends it as the person's next message. The app keeps no queue of its own.
    var setupQueued: String? { setupThread.steering?.held?.text }
    /// How Setup's last run ended, when the owner should know: they stopped it, or it
    /// failed part-way, with the message that started it to send again.
    enum RunEnd: Equatable { case stopped, failed(retry: String) }
    @Published private(set) var setupEnded: RunEnd? {
        // Its words belong to the failure they came with: any other end, or none, has none.
        didSet { if case .failed? = setupEnded {} else { setupEndedWhy = nil; setupEndedRetry = nil } }
    }
    /// The run whose stream ended `failed` here (`setupEnded`), as the stream named it; nil when it named none. The thread's
    /// `failed` for that run isn't said again; another run's still is (`setupRunFailedLine`).
    private var setupEndedRun: String?
    /// tafs cloud's words for why Coach's run followed here stopped, from the stream's end (a daily AI limit, the provider):
    /// nil when it sent none.
    @Published private(set) var setupEndedWhy: String?
    /// Whether sending Coach's failed message again is safe, as its stream's `end` said: false hides Try again at once;
    /// nil leaves it to the thread's `failed.retry` (`setupRetryLabel`).
    private var setupEndedRetry: Bool?

    /// The line under a Coach run that failed here: tafs cloud's words for why, from the stream's end or, once the thread
    /// is read, its `failed` for that run, as a taf's chat says them (`failedWords(why:)`); the app's own "stopped part-way"
    /// only when tafs cloud sent none. A daily AI limit then says so, and when it ends, instead of a vague stop.
    var setupFailedLine: String {
        if let why = setupEndedWhy?.trimmingCharacters(in: .whitespacesAndNewlines), !why.isEmpty { return why }
        if let failed = setupThread.failed, setupEndedRun == nil || setupEndedRun == failed.run { return failed.words }
        return Words.Coach.stoppedPartWayBeforeFinished
    }

    /// A run of Coach's that ended without an answer: tafs cloud's words (the thread's `failed`), as Coach's chat's last line,
    /// by a taf's chat's rules (`runFailedLine`, Android's `chatItems`):
    /// - one refused line per run: a run followed live here already ended with its own, with Retry (`setupEnded`), so the
    ///   thread's line for that run isn't added; another run's still is. A stream that named no run is taken as this one;
    /// - none while an answer streams, or while a new message is being sent (the old failure isn't its answer);
    /// - a chat with nothing in it (a new conversation) had no run here to fail.
    /// Its `at` is a moment after the thread's last message, so its id stays the same as items come.
    var setupRunFailedLine: TafsCloud.ChatMessage? {
        guard let failed = setupThread.failed, setupLive == nil, !setupSending, !setupFresh,
              let last = setupThread.items.map(\.at).max() else { return nil }
        if case .failed? = setupEnded, setupEndedRun == nil || setupEndedRun == failed.run { return nil }
        return TafsCloud.ChatMessage(at: last.addingTimeInterval(0.001), from: .taf, text: failed.words, session: "failed|" + failed.run)
    }

    /// The Setup chat shown (kiff/tafs#73): one the owner reopened or started here, the
    /// newest at launch (kiff/tafs#389), or nil for the latest ones together when there's
    /// no list to pick from.
    @Published private(set) var setupChat: String?
    /// The owner asked for a new conversation: the next message starts one.
    @Published private(set) var setupFresh = false
    /// Words were handed to this conversation from Home (a recipe): on a phone where Coach
    /// isn't started yet, the message box shows with them, and Send starts Coach.
    @Published private(set) var setupHanded = false
    /// Coach's tools as tafs cloud reads them from KIFF; nil before the read, and from a tafs
    /// cloud that doesn't say.
    @Published private(set) var coachTools: TafsCloud.CoachTools?
    /// The tools step is asked: at the end of a first Start, until given or put off.
    @Published var coachToolsAsked = false
    /// tafs cloud's first start for Coach (`GET /v1/setup`'s `start`), while the account has no
    /// Coach; nil from a tafs cloud that sends none, which starts Coach as before.
    @Published private(set) var coachStart: TafsCloud.CoachStart?
    /// Coach's first start as this phone checked it (`SignCheck`): the draft's exact bytes (their own canonical JSON), the
    /// batch's, and what the check made of KIFF's own preview of them, asked with this phone's session. The Card step draws
    /// only a passed check's lines, and the one approval signs only those bytes.
    @Published private(set) var coachDraftCheck: CoachDraftCheck?
    @Published private(set) var coachToolsError: String?
    @Published private(set) var givingCoachTools = false
    /// Setup's past chats, to reopen, newest first.
    @Published private(set) var setupChats: [TafsCloud.Chat] = []
    /// Setup's archived chats, under Archived (kiff/tafs#97).
    @Published private(set) var archivedSetupChats: [TafsCloud.Chat] = []
    /// tafs cloud's words for deleting a conversation, from the last chats-list read that sent them all; nil until one
    /// has, and then Delete conversation isn't offered (the app has no words of its own for it).
    @Published private(set) var chatDeleteWords: TafsCloud.DeleteWords?
    /// What the owner sent that tafs cloud's thread doesn't have yet (kiff/tafs#82): shown
    /// at once, and kept across reloads until tafs cloud's copy arrives, so a tapped choice
    /// shows when it's tapped, and once. A reload while the send is on its way would
    /// otherwise drop it until tafs cloud has it.
    private var setupSent: [TafsCloud.ChatMessage] = []
    /// The same for each taf's chat (kiff/tafs#138, item 48): one rule for both chats.
    private var chatSent: [UUID: [TafsCloud.ChatMessage]] = [:]

    /// Where Setup's next message goes. Every one says the app follows a new chat: tafs cloud
    /// starts one for a message to a chat that already handed a taf over (`followNewSetupChat`).
    private var setupTarget: TafsCloud.ChatTarget {
        var target = setupFresh ? TafsCloud.ChatTarget.new : setupChat.map { TafsCloud.ChatTarget(session: $0) } ?? .live
        target.newChatAfterHandover = true
        return target
    }

    /// The taf a new Setup conversation improves (kiff/tafs#107), by its id in tafs cloud:
    /// its first message goes to tafs cloud's improve route, which puts the taf's context in
    /// front. Nil for any other conversation.
    @Published private(set) var setupImproving: TafsCloud.CloudTaf?
    private var setupContextTafID: String?
    private var setupConversationGeneration = 0

    // MARK: Coach mode (kiff/tafs#138)

    /// Coach mode is open: Setup's conversation, over whatever is on screen.
    /// The first sign-in on this device, by KIFF or by pairing: the celebration shows over the home screen until Let's go
    /// (`ConnectedView`), raised by `useSession` as Home shows. Never in sample mode or the screenshots.
    @Published var justConnected = false
    /// Where the first run's marks are kept (`Onboarding.connectedSeenKey`, `cardsSeenKey`): this device's own settings;
    /// a test's own suite in the tests.
    var onboardingDefaults: UserDefaults = .standard
    @Published var coachOpen = false
    /// The taf whose page is on screen, the context Coach mode opens with; nil elsewhere.
    @Published var tafOnScreen: UUID?

    /// Opens Coach on the taf in view; elsewhere it reopens the current conversation.
    /// Returning to the same taf keeps its thread. Accepted work continues on the service.
    func openCoach() {
        // The Coach button while Coach drives the app stops it (docs/drive.md).
        if DriveSession.shared.isOn {
            DriveSession.shared.stop("stopped")
            return
        }
        // Coach opens on the taf on screen only for someone who manages it, as every other way into Coach on a
        // taf (`askCoachAbout`): tafs cloud takes improving a taf only from them. Anyone else gets Coach as it was.
        if let taf = tafOnScreen, mode != .kiff || manages(taf), setupContextTafID != cloudTaf(for: taf)?.id {
            improveTaf(taf)
        }
        coachOpen = true
    }

    /// A new conversation in Coach mode is on no taf (kiff/tafs#138, item 36): the owner
    /// asked for a new taf in one opened on a taf's page, and got that taf's next version.
    /// The taf on screen is offered in it, to improve with one tap. The pencil is a plain chat
    /// for good: Coach reopened on the same taf's page stays on it, never back in that taf's mode,
    /// so the taf on screen is marked as already chosen against.
    func newCoachConversation() {
        let onScreen = tafOnScreen.flatMap { cloudTaf(for: $0)?.id }
        newSetupChat()
        setupContextTafID = onScreen
    }

    /// Coach's conversation has nothing in it yet: no message, card or answer, sent or on its
    /// way, and no taf it improves. New conversation keeps it, with what's typed. An empty one
    /// about a taf ("Improve Refunds") isn't: the pencil opens a plain new one, so it always
    /// opens a plain chat.
    var coachChatIsEmpty: Bool {
        setupImproving == nil && setupThread.items.isEmpty && setupSent.isEmpty && setupUnsent.isEmpty
            && setupQueued == nil && setupLive == nil && !setupThinking
    }

    /// Starting a new taf is a conversation (kiff/tafs#138, item 59): Coach mode opens in a
    /// new one, on no taf. The old form, which turned on money tools with no limit, is gone.
    func startNewTaf() {
        newCoachConversation()
        coachOpen = true
    }

    /// A new Setup conversation on one taf, to improve it (kiff/tafs#107).
    func improveTaf(_ tafID: UUID) {
        newSetupChat()
        setupImproving = cloudTaf(for: tafID)
        setupContextTafID = setupImproving?.id
    }

    /// Whether Coach may be opened to improve this taf here (Needs you's Change the limit in Coach): someone who
    /// may use Coach and manages the taf, since changing a limit is changing its Card; the sample shows it.
    func mayImproveInCoach(_ tafID: UUID) -> Bool {
        mayUseCoach && (mode != .kiff || manages(tafID))
    }

    /// Coach on a taf, with words in the box for the owner to send (kiff/tafs#476, gaps 10 and
    /// 15): a not-done call's Ask Coach, or a taf's ask_coach card. Nothing is sent. Only for
    /// someone who may use Coach and manages the taf.
    func askCoachAbout(_ tafID: UUID, words: String) {
        guard mode == .kiff, mayUseCoach, manages(tafID) else { return }
        improveTaf(tafID)
        setupDraft = words
        coachOpen = true
    }

    /// Connected apps' Ask Coach: a new Coach conversation with "Help me connect {app} for a taf." in the box, for the person
    /// to edit and send; nothing is sent. With no app named (an app not listed), a new conversation, empty. Coach is the
    /// guided way to connect: it sets up the taf the app is for, and its Card names only what the job needs. As Android's
    /// `askCoachToConnect`. Someone who may not use Coach gets Coach as it opens anywhere else.
    func askCoachToConnect(_ app: String?) {
        guard mode == .kiff, mayUseCoach else { openCoach(); return }
        let name = (app ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        newSetupChat()
        setupDraft = name.isEmpty ? "" : Words.Connect.Apps.askCoachFirstMessage(app: name)
        coachOpen = true
    }

    /// What a not-done call's next step does on this taf's Activity row (kiff/tafs#476, gap 10).
    func nextStep(_ next: TafsCloud.NextStep, tafID: UUID, fallback: String) -> NextStepWords.Action {
        NextStepWords.action(next, agent: cloudTaf(for: tafID)?.kiffAgent, grants: grants, fallback: fallback)
    }

    func discussCardUnit(_ ask: TafsCloud.CardUnitException) {
        guard mode == .kiff, mayUseCoach,
              let taf = tafs.first(where: { cloudTaf(for: $0.id)?.id == ask.taf }), manages(taf.id) else { return }
        improveTaf(taf.id)
        setupDraft = ask.coach_text
        coachOpen = true
    }

    /// Home's steps, less those answered here that it still lists; an answered step Home no
    /// longer lists is forgotten.
    private func showSteps(_ listed: [TafsCloud.YourStep]) {
        answeredSteps.formIntersection(listed.map(\.handoff))
        answeredStillCounted = answeredSteps.count
        yourSteps = listed.filter { !answeredSteps.contains($0.handoff) }
    }

    /// Whether a step still waits for an answer from this phone: not one it just answered.
    func canAnswer(step handoff: String) -> Bool { !answeredSteps.contains(handoff) }

    /// The step `handoff` waits on, from Home's list or, for a taf's request, its work.
    func yourStep(_ handoff: String) -> TafsCloud.YourStep? {
        yourSteps.first { $0.handoff == handoff }
    }

    /// Whether this phone can answer a step: as for a hold, KIFF checks the device key's
    /// signature, so the session must hold it, and the person must answer the account's holds.
    var canAnswerSteps: Bool {
        mode == .kiff && canAnswerHolds != false && kiffTenant != nil && (sessionHasKey || !kiff.serverVerifiesSignatures)
    }

    /// Answers a step a taf handed its owner (docs/api.md › Your step): "done" or "skipped", to
    /// KIFF, as Android does. The hand-off is read from KIFF first, for the version the phone
    /// signs; one KIFF no longer waits on isn't sent. The answer is signed with the device key over
    /// `kiff.handoff.v1`: it grants nothing, so the approval key isn't asked for. KIFF tells the
    /// taf's run, which goes on: "Done" checks the vendor where it can, and "Skip it" withdraws
    /// what it prepared. `tafID` is the taf whose page it was answered on; Needs you's steps name
    /// their taf.
    func answerYourStep(_ step: TafsCloud.YourStep, done: Bool, tafID: UUID? = nil) async {
        guard mode == .kiff, !answeringSteps.contains(step.handoff), !answeredSteps.contains(step.handoff) else { return }
        guard canAnswerSteps, let tenant = kiffTenant else {
            lastError = kiff.serverVerifiesSignatures && !sessionHasKey ? Words.NeedsYou.signInAgainToAnswer : Words.NeedsYou.answerInKiff
            return
        }
        answeringSteps.insert(step.handoff)
        let gen = accountGeneration
        defer { if gen == accountGeneration { answeringSteps.remove(step.handoff) } }
        let answer = done ? "done" : "skipped"
        let current: KIFFClient.Handoff
        do {
            current = try await kiff.handoff(step.handoff)
        } catch {
            if gen == accountGeneration { lastError = Words.NeedsYou.YourStep.notAnswered(why: Self.answerRefusedWords(error)) }
            return
        }
        guard gen == accountGeneration else { return }
        guard current.status.isEmpty || current.status == "waiting" else {
            lastError = Words.NeedsYou.YourStep.ended
            drop(step)
            return
        }
        let at = SigningTime.next(now: clock())
        let message = KIFFClient.handoffMessage(tenant: tenant, handoffID: current.id, answer: answer, version: current.version, signedAt: at)
        let value: String
        do {
            // The prompt is tafs cloud's words for the answer and the step: "Done · Approve the transfer to Acme".
            let prompt = [done ? step.words.done : step.words.skip, step.what].filter { !$0.isEmpty }.joined(separator: " · ")
            value = try await signer.sign(message, reason: prompt)
        } catch {
            guard gen == accountGeneration else { return }
            lastError = ApprovalReadiness.cancelled(error) ?? Words.NeedsYou.YourStep.notAnsweredUnconfirmed
            return
        }
        guard gen == accountGeneration else { return }
        do {
            try await kiff.answerHandoff(current.id, answer: answer, signature: .init(signedAt: at, value: value))
        } catch KIFFClient.KIFFError.server(409, _, _) {
            // Answered meanwhile, on another phone, or ended: nothing more to do here.
            if gen == accountGeneration { lastError = Words.NeedsYou.YourStep.ended; drop(step) }
            return
        } catch {
            if gen == accountGeneration { lastError = Words.NeedsYou.YourStep.notAnswered(why: Self.answerRefusedWords(error)) }
            return
        }
        guard gen == accountGeneration else { return }
        drop(step)
        // Done on Needs you (not the taf's own page): back to the chat that asked, when tafs cloud named it.
        if done, tafID == nil, let t = step.taf, !step.session.isEmpty {
            await goBack(to: TafsCloud.AskingChat(taf: t.id, session: step.session))
        }
        // The taf's work shows the run going on once it hears the answer.
        let taf = tafID ?? step.taf.flatMap { t in cloudTafs.first { $0.value.id == t.id }.flatMap { holderIDs[$0.key] } }
        await refresh()
        if let taf, works[taf] != nil { await loadWork(taf) }
    }

    /// Takes an answered or ended step off Needs you at once, and its count, while Home still lists it.
    private func drop(_ step: TafsCloud.YourStep) {
        answeredSteps.insert(step.handoff)
        if yourSteps.contains(where: { $0.handoff == step.handoff }) { answeredStillCounted += 1 }
        yourSteps.removeAll { $0.handoff == step.handoff }
        if requestedStep == step.handoff { requestedStep = nil }
    }

    /// The app as the owner knows it, for a Face ID or Touch ID prompt: "Stripe", never a server's
    /// slug ("stripe-mcp") or host.
    nonisolated static func promptApp(_ grant: PlanqueClient.Grant) -> String {
        KIFFMapping.vendorWords(grant.vendor)
    }

    /// A connection's app as Connect apps names it ("Gmail"), by its grant or its catalog entry,
    /// else planque's vendor in people's words (as Android's `ConnectionWords.appName`).
    func appName(_ grant: PlanqueClient.Grant) -> String {
        let listed = connectApps?.apps.first { app in
            app.grants.contains(grant.id) || (grant.entry.map { e in app.entry == e || app.routes.contains { $0.entry == e } } ?? false)
        }
        if let name = listed?.displayName.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty { return name }
        return Self.promptApp(grant)
    }

    /// A sign-in card's app: the card's service, else the connection's app; nil when neither is
    /// known (as Android's `signInWords`, Android 1.27.8).
    nonisolated static func signInApp(service: String?, app: String?) -> String? {
        [service, app].compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }.first { !$0.isEmpty }
    }

    /// A sign-in card's title: "Sign in at Gmail", and "Sign in at the vendor" only when no app is
    /// known. Never a connection's status.
    nonisolated static func signInWords(app: String?) -> String {
        app.map { Words.Coach.SignIn.at(vendor: "\($0)") } ?? Words.Coach.SignIn.atVendor
    }

    /// The prompt read last before connecting: "Connect Stripe to Disputes", or "Connect Stripe"
    /// when no taf is named yet, never "to a taf" (as Android's `connectPrompt`).
    func connectPrompt(_ grant: PlanqueClient.Grant) -> String {
        let app = Self.promptApp(grant)
        guard let taf = namedTaf(grant.request.agent, grant: grant) else {
            return PromptReason.pick(Words.Connect.Prompt.connectApp(vendor: "\(app)"), mac: Words.Connect.Prompt.connectAppMac(vendor: "\(app)"))
        }
        return PromptReason.pick(Words.Connect.Prompt.connect(vendor: "\(app)", agent: "\(taf)"),
                                 mac: Words.Connect.Prompt.connectMac(vendor: "\(app)", agent: "\(taf)"))
    }

    /// The same, for a connection by key: "Give Stripe its key for Disputes", or "Give Stripe its key".
    func giveKeyPrompt(_ grant: PlanqueClient.Grant) -> String {
        let app = Self.promptApp(grant)
        guard let taf = namedTaf(grant.request.agent, grant: grant) else { return Words.Connect.Prompt.giveKeyApp(vendor: "\(app)") }
        return Words.Connect.Prompt.giveKey(vendor: "\(app)", agent: "\(taf)")
    }

    /// The taf a request is for, by its name: planque's, the label given, or the app's taf for
    /// that agent; nil when none is named.
    func namedTaf(_ agent: String?, grant: PlanqueClient.Grant? = nil, label: String? = nil) -> String? {
        [grant?.agentName, label, agent.flatMap { holderIDs[$0] }.flatMap { taf($0)?.name }]
            .compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }.first { !$0.isEmpty }
    }

    /// The taf as its owner knows it, for a Face ID or Touch ID prompt, the last thing read before
    /// signing: its name, as planque or the draft keeps it or as Home lists it, never its agent id.
    func promptTaf(_ agent: String?, grant: PlanqueClient.Grant? = nil, label: String? = nil) -> String {
        namedTaf(agent, grant: grant, label: label) ?? Words.NeedsYou.aTaf
    }

    func dismissCardUnit(_ exception: TafsCloud.CardUnitException) async {
        guard mode == .kiff, canAnswerHolds != false, let tenant = kiffTenant,
              let taf = tafs.first(where: { cloudTaf(for: $0.id)?.id == exception.taf }),
              let agent = cloudTaf(for: taf.id)?.kiffAgent, dismissingCardUnits.insert(exception.id).inserted else { return }
        let gen = accountGeneration
        defer { if gen == accountGeneration { dismissingCardUnits.remove(exception.id) } }
        do {
            let current = try await kiff.cardException(exception.id)
            guard gen == accountGeneration else { return }
            guard current.kind == "card_unit", current.status == "held", current.subject == agent, let version = current.accountingVersion else {
                lastError = Words.NeedsYou.CardUnit.changed
                return
            }
            let at = SigningTime.next()
            let message = KIFFClient.answerMessage(tenant: tenant, exceptionID: current.id, answer: Self.kiffAnswer(.refuse), nextStep: nil, accountingVersion: version, signedAt: at)
            let signature = try await signer.sign(message, reason: Words.NeedsYou.CardUnit.dismissPrompt(title: "\(exception.title)"))
            guard gen == accountGeneration else { return }
            try await kiff.reject(current.id, signature: .init(signedAt: at, value: signature))
            guard gen == accountGeneration else { return }
            // KIFF confirmed the dismissal: cached views stop offering the same answer at once.
            presentationGeneration += 1
            cardUnitExceptions.removeAll { $0.id == exception.id }
            for (key, var view) in tafSetups {
                view.card_unit_exceptions?.removeAll { $0.id == exception.id }
                tafSetups[key] = view
            }
            for (key, var cache) in activityPages {
                cache.pages = cache.pages.map { old in
                    var page = old
                    page.card_unit_exceptions?.removeAll { $0.id == exception.id }
                    return page
                }
                cache.etag = nil
                cache.loading = false; cache.moreWhenReady = false
                activityPages[key] = cache
            }
            for (key, var cache) in runPages {
                cache.loading = false; cache.moreWhenReady = false
                runPages[key] = cache
            }
            await refresh()
            await loadTafSetup(taf.id)
        } catch {
            if gen == accountGeneration { lastError = Words.NeedsYou.CardUnit.notDismissed(why: error.localizedDescription) }
        }
    }

    /// A new Setup conversation: an empty chat, and the next message starts it.
    func newSetupChat() {
        leavingSetupConversation()
        setupConversationGeneration += 1
        setupStream?.cancel(); setupStream = nil; setupLive = nil; setupSending = false
        setupContextTafID = nil
        setupImproving = nil
        setupChat = nil
        setupFresh = true
        setupHanded = false
        setupThread = SetupThread()
        setupSent = []
        setupAwaiting = nil
        setupUnsent = []
        setupEnded = nil
        setupError = nil
    }

    /// "Finish setting up" on another agent whose setup stopped partway (docs/tafs.md): Coach
    /// opens on the chat where it stopped. Reading that chat is what makes the taf, at tafs cloud;
    /// the next Home read lists it with the tafs. Only Coach's own chat, for someone who may use
    /// Coach; false otherwise, and the row opens as any other agent's.
    func canFinishSetup(_ finish: TafsCloud.HomeTaf.Finish?) -> Bool {
        guard mode == .kiff, mayUseCoach, let finish, finish.usable, let coach = setupTaf?.id else { return false }
        return finish.taf == coach
    }

    func finishSetup(_ finish: TafsCloud.HomeTaf.Finish) async {
        guard canFinishSetup(finish) else { return }
        coachOpen = true
        await openSetupChat(finish.session)
    }

    /// How many more need the person, said once in the chat an approval went back to ("2 more need you"), until it's
    /// tapped or the chat closes; nil when none wait.
    @Published var moreNeedYou: Int?

    /// The chat an approval goes back to: only the held call's own taf's, or Coach's (`setup`, whose installs ask for
    /// another taf's version). Another taf's chat is never opened, whatever tafs cloud named.
    static func backTo(_ chat: TafsCloud.AskingChat?, heldBy taf: String) -> TafsCloud.AskingChat? {
        guard let chat, chat.usable, chat.taf == taf || chat.taf == setupAgent else { return nil }
        return chat
    }

    /// Back to the chat that asked after an approval made elsewhere (design/approve-back-to-chat-mockup): Coach's own chat
    /// for Coach, else the taf's chat; a taf this phone doesn't list opens nothing, and Needs you stays.
    func goBack(to chat: TafsCloud.AskingChat) async {
        guard mode == .kiff, chat.usable else { return }
        if chat.taf == Self.setupAgent {
            guard mayUseCoach else { return }
            coachOpen = true
            await openSetupChat(chat.session)
        } else {
            guard let id = cloudTafs.first(where: { $0.value.id == chat.taf }).flatMap({ holderIDs[$0.key] }) else { return }
            requestedTab = .tafs
            requestedTafPage = TafPageRequest(taf: id, page: .chat)
        }
        let more = needsYouCount
        moreNeedYou = more > 0 ? more : nil
    }

    /// A Coach chat waiting on the owner, from Needs you: Coach opens on that chat, where its card waits.
    func openCoachWaiting(_ waiting: TafsCloud.CoachWaiting) async {
        guard mode == .kiff, mayUseCoach, !waiting.session.isEmpty else { return }
        coachOpen = true
        await openSetupChat(waiting.session)
    }

    /// Set aside, on this row: only signed in (not the sample), and only when tafs cloud sent its
    /// words (`words.set_aside`). The app decides nothing else about it.
    func canSetAside(_ waiting: TafsCloud.CoachWaiting) -> Bool {
        mode == .kiff && !waiting.session.isEmpty && !waiting.words.setAside.isEmpty
    }

    /// "Set all aside", above the rows: only with two or more, signed in, and when tafs cloud sent
    /// `coach_waiting_clear`.
    var setAllAside: TafsCloud.CoachWaitingClear? {
        guard mode == .kiff, coachWaiting.count > 1 else { return nil }
        return coachWaitingClear
    }

    /// Sets a waiting Coach chat aside, or every one with nil (docs/api.md › Coach waiting): tafs
    /// cloud's "not now", never an approval, and nothing is signed. One call per chat at a time: a
    /// chat already being set aside sends nothing until tafs cloud answers. The row goes once tafs
    /// cloud says so, Coach no longer shows that chat, and Home is read again for its count. A
    /// refusal keeps the row and says why, in tafs cloud's words. True once tafs cloud took it.
    @discardableResult
    func setAsideCoach(_ session: String?) async -> Bool {
        guard mode == .kiff else { return false }
        // Set all aside ends every chat tafs cloud listed, so it's guarded by all of them, rows
        // hidden while being set aside included: no second call for a chat already on its way.
        let sessions = session.map { Set([$0]) } ?? Set(coachWaitingListed.map(\.session))
        // Checked and marked before anything is awaited, so on the main actor no second call slips in between.
        guard !sessions.isEmpty, settingAside.isDisjoint(with: sessions) else { return false }
        settingAside.formUnion(sessions)
        let gen = accountGeneration
        // This phone's signed read of its connections: tafs cloud withdraws a connection the chat asked for.
        let signer = self.signer
        planque.tenant = kiffTenant
        var proof: String?
        if planqueReady && sessionHasKey { proof = try? await planque.grantsReadProof(signedBy: { try signer.signConfirmed($0) }) }
        let done: TafsCloud.SetAside
        do {
            guard gen == accountGeneration else { return false }
            done = try await cloud.setAsideCoach(session, proof: proof)
        } catch {
            guard gen == accountGeneration else { return false }
            settingAside.subtract(sessions)
            lastError = (error as? TafsCloud.CloudError).map { $0.words ?? $0.message } ?? error.localizedDescription
            return false
        }
        guard gen == accountGeneration else { return false }
        settingAside.subtract(sessions)
        let ended = Set(done.setAside)
        coachWaitingListed.removeAll { ended.contains($0.session) }
        setAsideChats.formUnion(ended)
        // Coach no longer shows a chat that was set aside: its next message would go on in the
        // ended session. A new conversation instead, as Android 1.27.1 does.
        if let shown = setupChat ?? (setupFresh ? nil : setupThread.session), ended.contains(shown) { newSetupChat() }
        Haptics.success()
        await refresh()
        return true
    }

    /// Sets a held reply aside from Needs you (`POST /v1/tafs/{id}/doors/replies/{run}`, `set_aside`), with tafs cloud's
    /// words: it sends nothing, signs nothing, and keeps the reply in the taf's doors, to send or answer from there. One
    /// call per reply at a time. Home is read again so the row goes; a refusal keeps it and says why. True once taken.
    @discardableResult
    func setAsideHeldReply(_ taf: Taf) async -> Bool {
        // tafs cloud knows the taf by its own id, as its doors do (`doors(for:)`), never by this phone's.
        guard mode == .kiff, let aside = taf.heldReplyAside, let cloudID = cloudTaf(for: taf.id)?.id,
              !settingReplyAside.contains(aside.run) else { return false }
        settingReplyAside.insert(aside.run)
        defer { settingReplyAside.remove(aside.run) }
        let gen = accountGeneration
        do {
            try await cloud.answerReply(cloudID, run: aside.run, body: TafsCloud.setAsideReplyBody, signature: nil)
        } catch {
            guard gen == accountGeneration else { return false }
            lastError = (error as? TafsCloud.CloudError).map { $0.words ?? $0.message } ?? error.localizedDescription
            return false
        }
        guard gen == accountGeneration else { return false }
        await refresh()
        return true
    }

    /// Reopens one of Setup's chats: it's shown alone, and messages go on in it.
    func openSetupChat(_ session: String) async {
        leavingSetupConversation()
        // Opened again: a move it once made (a message tafs cloud moved on after a hand-over) no longer sends its words on.
        setupBoxMoves["chat:" + session] = nil
        setupConversationGeneration += 1
        setupStream?.cancel(); setupStream = nil; setupLive = nil; setupSending = false
        setupContextTafID = nil
        setupImproving = nil
        setupChat = session
        setupFresh = false
        setupUnsent = []
        setupSent = []
        setupEnded = nil
        await loadSetupThread()
    }

    /// Reads Setup's past chats, for the list to reopen.
    func loadSetupChats() async {
        guard mode == .kiff, let s = setupTaf else { return }
        let gen = accountGeneration
        guard let read = try? await cloud.chatsRead(s.id), gen == accountGeneration else { return }
        setupChats = read.chats
        if let words = read.delete { chatDeleteWords = words }
    }

    /// Archives one of Setup's chats (kiff/tafs#82): tafs cloud keeps it out of the list
    /// and the thread from then on, on every phone. The one shown gives way to a new
    /// conversation. False, with why in `lastError`, when tafs cloud didn't take it.
    @discardableResult
    func archiveSetupChat(_ session: String) async -> Bool {
        guard mode == .kiff, let s = setupTaf else { return false }
        let gen = accountGeneration
        do {
            try await cloud.archiveChat(s.id, session: session)
        } catch {
            guard gen == accountGeneration else { return false }
            lastError = Words.Taf.notArchived(why: "\(error.localizedDescription)")
            return false
        }
        guard gen == accountGeneration else { return false }
        setupChats.removeAll { $0.session == session }
        if setupChat == session || (setupChat == nil && setupThread.session == session) { newSetupChat() }
        return true
    }

    /// Reads Setup's archived chats, for Archived (kiff/tafs#97).
    func loadArchivedSetupChats() async {
        guard mode == .kiff, let s = setupTaf else { return }
        let gen = accountGeneration
        guard let read = try? await cloud.archivedChatsRead(s.id), gen == accountGeneration else { return }
        archivedSetupChats = read.chats
        if let words = read.delete { chatDeleteWords = words }
    }

    /// Deletes one of Coach's conversations for good, after the person confirmed it in tafs cloud's words: it leaves both
    /// lists, and the one shown gives way to a new conversation. tafs cloud decides whose it is, and the app decides nothing:
    /// - one it doesn't have (404: already gone, or never this person's) leaves the lists, with nothing said;
    /// - one still working or waiting on a card (409) stays, with the refusal's own words;
    /// - any other failure keeps it, with `failed` from the last read, so the line is on hand with no network.
    /// Never asked without tafs cloud's words: Delete isn't offered until a read has brought them.
    func deleteSetupChat(_ session: String) async -> ChatDeleted {
        guard mode == .kiff, let s = setupTaf, let words = chatDeleteWords else { return .notAsked }
        let gen = accountGeneration
        do {
            try await cloud.deleteChat(s.id, session: session)
        } catch let e as TafsCloud.CloudError where e.status == 404 {
            // Already gone, or never this person's: it leaves the lists all the same.
        } catch let e as TafsCloud.CloudError where e.status == 409 {
            guard gen == accountGeneration else { return .notAsked }
            return .kept(e.localizedDescription)
        } catch {
            guard gen == accountGeneration else { return .notAsked }
            return .kept(words.failed)
        }
        guard gen == accountGeneration else { return .notAsked }
        setupChats.removeAll { $0.session == session }
        // Deleted for good: what was typed in it goes with it.
        setupBoxes["chat:" + session] = nil
        chatFiles[Self.setupFiles + "@chat:" + session] = nil
        archivedSetupChats.removeAll { $0.session == session }
        // An attachment opened from it keeps a copy on the phone, which would outlive "deleted for good": that folder is only
        // a cache, so all of it goes.
        Self.removeOpenedAttachments()
        // The watch's kept Coach thread can hold this conversation's turns (its words go to Coach's own chat when its
        // requests are switched off): it drops that copy. Only a cache, read again on its next visit.
        Self.forgetOnWatch()
        if setupChat == session || (setupChat == nil && setupThread.session == session) { newSetupChat() }
        return .gone
    }

    /// What became of a conversation the person asked to delete.
    enum ChatDeleted: Equatable {
        /// Gone from tafs cloud (or it never had it), and from both lists.
        case gone
        /// Still there, with the line saying why: the 409's own words, or tafs cloud's `failed`.
        case kept(String)
        /// Nothing was asked: no words from tafs cloud yet, or the account changed meanwhile.
        case notAsked
    }

    /// Puts an archived chat of Setup's back in the list (kiff/tafs#97). False, with why in
    /// `lastError`, when tafs cloud didn't take it.
    @discardableResult
    func unarchiveSetupChat(_ session: String) async -> Bool {
        guard mode == .kiff, let s = setupTaf else { return false }
        let gen = accountGeneration
        do {
            try await cloud.unarchiveChat(s.id, session: session)
        } catch {
            guard gen == accountGeneration else { return false }
            lastError = Words.Taf.notPutBack(why: "\(error.localizedDescription)")
            return false
        }
        guard gen == accountGeneration else { return false }
        archivedSetupChats.removeAll { $0.session == session }
        await loadSetupChats()
        return true
    }

    /// The chat a message went into is the one shown from then on, once a new one is started.
    private func settleSetupChat(_ session: String) {
        guard setupFresh else { return }
        let before = setupBoxKey
        setupChat = session
        setupFresh = false
        // The same conversation, now named: what's in its box follows it.
        moveSetupBox(from: before, to: setupBoxKey)
    }

    /// tafs cloud started a new chat for the message just sent to the chat shown, which had
    /// already handed a taf over (docs/api.md, `new_chat_after_handover`): the answer or the
    /// stream's `session` event says `new_session: true` with another session. Coach follows it:
    /// the new chat is the one shown, with the message just sent (`sent`, the local copy) and the
    /// answer streaming into it; the old chat stays under Previous conversations, as tafs cloud
    /// lists it. What else was on its way belonged to the old chat, which tafs cloud has. True
    /// once it moved: the conversation is a new one then, and the caller goes on in it.
    @discardableResult
    private func followNewSetupChat(_ session: String, newSession: Bool, sent: String?) -> Bool {
        guard newSession, !session.isEmpty, let open = setupChat, open != session else { return false }
        let before = setupBoxKey
        setupConversationGeneration += 1
        setupChat = session
        // The person opened nothing: tafs cloud moved their message to a new chat, and what they typed meanwhile goes with it.
        moveSetupBox(from: before, to: setupBoxKey)
        setupFresh = false
        setupSent = setupSent.filter { $0.id == sent }
        setupThread = SetupThread(messages: setupSent)
        setupAnsweredCard = nil
        setupLiveBefore = Set(setupThread.items.map(\.id))
        return true
    }

    /// Setup's KIFF agent: one per account.
    static let setupAgent = "setup"

    /// Reads whether the account has Setup, and its thread.
    func loadSetup() async {
        guard mode == .kiff else { return }
        let gen = accountGeneration
        guard let read = try? await cloud.setupRead(), gen == accountGeneration else { return }
        tookTimeZone(read.timeZone)
        setupTaf = read.setup
        // A Coach that talked first is started after a relaunch too: tafs cloud says so on every read while its tools are to
        // give (`tools.talks_first`), so its chat shows, never the intro and Start over it.
        coachTalkedFirst = read.setup != nil && (coachTalkedFirst || read.tools?.talksFirst == true)
        // No Coach yet: tafs cloud's first start, when it sends one, is drawn as the tools step,
        // whose one button starts Coach and gives its tools under one Face ID.
        coachStart = read.setup == nil ? read.start : nil
        // Shown = signed: KIFF's own words for the draft's exact bytes, asked by this phone, before the step is drawn.
        var checked: CoachDraftCheck? = nil
        if let start = coachStart { checked = await checkCoachDraft(start) }
        guard gen == accountGeneration else { return }
        coachDraftCheck = checked
        showCoachTools(read.setup == nil ? coachStart.flatMap { $0.startable ? $0.tools : nil } : read.tools)
        if read.setup != nil { await loadSetupThread() }
        await loadRecipes()
    }

    /// Reads the recipes a new Coach conversation opens to (kiff/tafs#476). Not read, the
    /// conversation opens without them; Coach still takes any job.
    func loadRecipes() async {
        guard mode == .kiff else { return }
        let gen = accountGeneration
        guard let r = try? await cloud.recipes(), gen == accountGeneration else { return }
        recipes = r
    }

    /// Reads the gallery of ready-made jobs. A read that fails keeps what was read; a tafs
    /// cloud without the route leaves none, so + New opens Coach as before.
    /// The reference set's connections over the sample: planque's, each under the sample taf its agent
    /// stands for, so one app's screen lists them by taf.
    private func useSampleConnections() {
        guard let sample = SampleScreens.grants else { return }
        for (agent, key) in SampleScreens.grantAgents {
            if let taf = tafs.first(where: { templateOf[$0.id] == key }) { holderIDs[agent] = taf.id }
        }
        grants = sample
    }

    func loadGallery() async {
        guard mode == .kiff else {
            // The reference set's job gallery over the sample (`-screenshots YES`).
            if mode == .sample, Screenshots.enabled { gallery = SampleScreens.gallery }
            return
        }
        let gen = accountGeneration
        do {
            let g = try await cloud.recipesGallery()
            guard gen == accountGeneration else { return }
            gallery = g
        } catch let e as TafsCloud.CloudError where e.status == 404 {
            if gen == accountGeneration { gallery = nil }
        } catch {}
    }

    /// Reads the account's "Show suggestions" setting, for Account.
    func loadSuggestions() async {
        guard mode == .kiff else { return }
        let gen = accountGeneration
        guard let read = try? await cloud.suggestions(), gen == accountGeneration else { return }
        suggestions = read
    }

    /// Turns the account's suggestions off for good, or on again, in tafs cloud: it decides what
    /// a new Coach conversation shows, and the recipes are read again. A refusal is said in tafs
    /// cloud's words.
    func setSuggestions(_ show: Bool) async {
        guard mode == .kiff, !suggestionsBusy else { return }
        let gen = accountGeneration
        suggestionsBusy = true
        suggestionsError = nil
        defer { if gen == accountGeneration { suggestionsBusy = false } }
        do {
            let now = try await cloud.setSuggestions(show)
            guard gen == accountGeneration else { return }
            suggestions = now
            await loadRecipes()
        } catch {
            if gen == accountGeneration { suggestionsError = Words.Settings.suggestionsNotChanged(why: error.localizedDescription) }
        }
    }

    /// A recipe tapped: its words go in Coach's message box, for the person to edit and send.
    /// Nothing is sent.
    func fillRecipe(_ recipe: TafsCloud.Recipes.Recipe) {
        setupDraft = recipe.say
    }

    /// Whether Home with no taf lists the recipes: the account's list is read and empty, and
    /// tafs cloud says to show them (`home.shown`). Home then leads with tafs cloud's line.
    var homeListsRecipes: Bool {
        mode == .kiff && listLoaded && !listUnread && tafs.isEmpty && recipes?.homeListsRecipes == true
    }

    /// A recipe handed to Coach from Home: a new conversation with the recipe's words in the
    /// message box, for the person to edit and send, as a recipe tap in Coach does. Nothing is
    /// sent, and nothing is asked of the person yet: on a phone where Coach isn't started, the
    /// words show first and Send starts it (`submitSetup`).
    func handRecipeToCoach(_ recipe: TafsCloud.Recipes.Recipe) {
        handWordsToCoach(recipe.say)
    }

    /// Words handed to Coach from Home (a recipe's, or the first taf to try's `say`), as a recipe tap does.
    func handWordsToCoach(_ words: String) {
        guard mode == .kiff, mayUseCoach else { return }
        newSetupChat()
        setupDraft = words
        setupHanded = true
        coachOpen = true
    }

    /// Coach is started on this phone: it has its taf, and planque has this phone's key; or Coach talked first
    /// (`startCoachTalksFirst`), its agent alone with no Face ID, and planque comes with its tools when they're given.
    var setupStarted: Bool { setupTaf != nil && (planqueReady || coachTalkedFirst) }
    /// Coach's first start on this phone was its agent alone: Coach is started, with no planque key yet.
    @Published private(set) var coachTalkedFirst = false

    func loadSetupThread() async {
        guard mode == .kiff, let s = setupTaf else { return }
        // A new conversation has nothing to read until its first message is sent.
        if setupFresh { return }
        let gen = accountGeneration
        let conversation = setupConversationGeneration
        // No conversation chosen yet (at launch): Coach opens on its newest alone, the earlier
        // ones under Previous conversations, never several together (kiff/tafs#389). Without
        // the list, or with none yet, the thread reads as before.
        if setupChat == nil, let chats = try? await cloud.chats(s.id) {
            guard gen == accountGeneration, conversation == setupConversationGeneration else { return }
            setupChats = chats
            if setupChat == nil, !setupFresh, let newest = chats.max(by: { $0.updated < $1.updated }) {
                // A chat set aside here is never the one Coach goes on in: a new conversation instead.
                if setAsideChats.contains(newest.session) {
                    // What was typed before the newest was known goes with the new conversation started in its place.
                    let before = setupBoxKey
                    newSetupChat()
                    moveSetupBox(from: before, to: setupBoxKey)
                    return
                }
                let before = setupBoxKey
                setupChat = newest.session
                // What was typed before the newest was known is that conversation's.
                moveSetupBox(from: before, to: setupBoxKey)
            }
            if setupFresh { return }
        }
        // This phone's signed read of its connections, and the steps it signs: tafs cloud then marks each
        // approval card still waiting with what its fingerprint will sign (`signs`), so the card draws the
        // Card as being signed only when it is. Without them, the cards come as before.
        let signer = self.signer
        planque.tenant = kiffTenant
        var proof: String?
        if planqueReady && sessionHasKey { proof = try? await planque.grantsReadProof(signedBy: { try signer.signConfirmed($0) }) }
        guard gen == accountGeneration, conversation == setupConversationGeneration else { return }
        // Coach's run ended since the last read, seen here rather than on a stream: Home is read again.
        var runEnded = false
        do {
            let thread = try await cloud.setupThread(s.id, session: setupChat, proof: proof, can: Self.stepsSignedHere)
            guard gen == accountGeneration, conversation == setupConversationGeneration, !setupFresh else { return }
            // At work at the last read, idle now, and no stream to say so at its end.
            runEnded = setupThread.working != nil && thread.working == nil && setupLive == nil
            setupThread = withSent(thread)
            setupError = nil
            settleSetupAwaiting()
            settleSetupSteering()
            // Coach handed the taf over and said its last words: its run is done, whatever the
            // stream still holds open, so Stop goes (kiff/tafs#476). tafs cloud's `working` still
            // says if a run is at work, and a message on its way keeps it.
            if setupLive != nil, thread.working == nil, !setupSending, setupSent.isEmpty, thread.handedOver(session: setupLive?.session) {
                setupLive = nil
                setupAwaiting = nil
                runEnded = true
            }
        } catch {
            guard gen == accountGeneration, conversation == setupConversationGeneration else { return }
            setupError = Words.Coach.conversationNotLoaded(why: "\(error.localizedDescription)")
            return
        }
        // Setup ended or was handed over: Needs you's row for this chat, and its badge, go now.
        if runEnded {
            await refresh()
            guard gen == accountGeneration, conversation == setupConversationGeneration else { return }
        }
        // What an approval needs to be shown: planque's grant and KIFF's draft.
        let approvals = setupThread.components.map(\.component).filter { $0.type == .approval || $0.type == .signIn }
        // A grant not read yet, or read before an approval of it appeared: Setup can ask to
        // approve more on a grant the app already holds (a read tool after the sign-in), and
        // the grant as read before doesn't answer that (kiff/tafs#138).
        if approvals.contains(where: { c in
            guard let g = c.grant else { return false }
            guard c.type == .approval, setupThread.answer(to: c.id) == nil else { return !grants.contains { $0.id == g } }
            // Not read yet, read before this card, or read as it was before the card (item 3
            // on kiff/tafs#236): read again, for the first minute of the card.
            return !grants.contains { $0.id == g } || !grantsReadFor.contains(c.id)
                || (!changedSince(c) && staleRetry(c))
        }) {
            await refreshConnections()
        }
        for c in approvals {
            guard let d = c.draft, setupDrafts[d]?.confirmed != true else { continue }
            await readCardDraft(d)
            guard gen == accountGeneration else { return }
        }
    }

    /// Reads KIFF's draft of a card's Card. A read KIFF refuses keeps KIFF's reason for the card,
    /// which says it with Try again, never a card left on "Reading…" for good with Approve off.
    /// A draft read before stays drawn.
    @discardableResult
    func readCardDraft(_ id: String) async -> Bool {
        let gen = accountGeneration
        do {
            let draft = try await kiff.draft(id: id)
            guard gen == accountGeneration else { return false }
            setupDrafts[id] = draft
            setupDraftErrors[id] = nil
            return true
        } catch {
            guard gen == accountGeneration else { return false }
            setupDraftErrors[id] = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
            return false
        }
    }

    /// Starts connecting tools, once per account, behind one Face ID: planque gets this
    /// phone's key and a connector key, and Setup is started from a draft with no tools,
    /// whose key tafs cloud claims. Done before the first message, so every grant Setup
    /// asks for can be read and shown.
    /// Coach talks before its own Cards (tafs cloud's `talks_first` start): its first start is its agent
    /// alone, a KIFF draft with no Card (`no_tools`), signed by the device key with no prompt, never the fingerprint or the
    /// approval key, and claimed by tafs cloud as ever. It grants nothing: KIFF's gateway offers an agent only the tools a
    /// Card of its own covers. So it asks for no Face ID. It goes only to a session that holds its approval key
    /// (`coachTalksFirst`): KIFF refuses every draft from a view-only session (`403 view_only`), so a phone with no Face
    /// ID keeps the wall and Check again. Coach's tools and Cards
    /// come later as one approval (`tools.talks_first`), when its plan first needs a tool. Only the exact draft tafs cloud
    /// served is sent (`talksFirstStartable`): anything more needs the fingerprint and goes the usual way.
    func startCoachTalksFirst(tenant: String) async -> Bool {
        guard coachTalksFirst, let start = coachStart else { return false }
        startingSetup = true
        defer { startingSetup = false }
        let gen = accountGeneration
        let signer = self.signer
        kiff.tenant = tenant
        kiff.setupSigner = { try signer.signConfirmed($0) }
        defer { kiff.setupSigner = nil }
        let label = ((try? JSONSerialization.jsonObject(with: start.draft?.body ?? Data())) as? [String: Any])?["label"] as? String ?? "Coach"
        do {
            let draft = try await kiff.submitNoToolsDraft(agentID: Self.setupAgent, label: label)
            guard gen == accountGeneration, let secret = draft.claimSecret else {
                if gen == accountGeneration { setupError = Words.Kiff.kiffDidNotAnswerExpected }
                return false
            }
            let taf = try await cloud.startSetup(draftID: draft.id, claimSecret: secret)
            guard gen == accountGeneration else { return false }
            setupTaf = taf
            coachTalkedFirst = true
            coachStart = nil
            await loadSetupThread()
            return true
        } catch {
            guard gen == accountGeneration else { return false }
            setupError = Words.Coach.couldntStart(why: error.localizedDescription)
            return false
        }
    }

    func startSetup() async -> Bool {
        guard mode == .kiff, sessionHasKey, let tenant = kiffTenant else {
            setupError = Words.SignIn.againToSign
            return false
        }
        if planqueReady, setupTaf != nil { return true }
        guard !startingSetup else { return false }
        // Coach talks first: its first start is its agent alone, with no Face ID, so a person writes at once.
        if setupTaf == nil, coachTalksFirst {
            return await startCoachTalksFirst(tenant: tenant)
        }
        startingSetup = true
        defer { startingSetup = false }
        let gen = accountGeneration
        do {
            _ = try await signer.sign(Data("tafs.setup.v1|\(tenant)".utf8), reason: PromptReason.pick(Words.Coach.Prompt.connectTools, mac: Words.Coach.Prompt.connectToolsMac), grants: true)
        } catch { return false }
        guard gen == accountGeneration else { return false }
        let signer = self.signer
        kiff.tenant = tenant
        kiff.setupSigner = { try signer.signConfirmed($0) }
        planque.tenant = tenant
        planque.signer = { try signer.signConfirmed($0) }
        defer { kiff.setupSigner = nil; planque.signer = nil }
        // Approvals are set up here, not before sign-in (docs/approvals.md): a phone that signed in
        // before it could approve gives KIFF its approval key now, under the same Face ID.
        if !sessionHasApprovalKey { await registerApprovalKey() }
        guard gen == accountGeneration else { return false }
        // tafs cloud's first start, the pair or the draft alone, is signed by the approval key: with a
        // key KIFF doesn't hold, nothing is sent, and it says so in the words both phones use.
        if coachStart?.startable == true, approvalKeyUnheld {
            setupError = approvalKeyRefused()
            return false
        }
        await keepKIFFAlerts(tenant: tenant, gen: gen)
        if !planqueReady {
            guard await enrolPlanque(tenant: tenant, gen: gen) else {
                setupError = lastError
                return false
            }
        }
        if setupTaf == nil {
            do {
                let read = try await cloud.setupRead()
                guard gen == accountGeneration else { return false }
                if let existing = read.setup {
                    setupTaf = existing
                } else if let start = read.start, start.startable {
                    // A start read only now, with a key KIFF doesn't hold: nothing is sent.
                    if approvalKeyUnheld {
                        coachStart = start
                        setupError = approvalKeyRefused()
                        return false
                    }
                    // After a Card step, only what it showed is sent: this read's batch and draft, byte for byte, and its
                    // plain list equal to the draft. On any difference nothing is sent, and the step is drawn again from
                    // this read for the person to read and approve again.
                    if let shown = coachStart, shown.cardStep(face: Biometry.isFace),
                       Self.startBodies(shown) != Self.startBodies(start) || !start.cardStepSigns || !start.batchSigns(mcp: coachMCP) ||
                       coachDraftSigns(start) == nil {
                        // The step is drawn again from this read, checked again against KIFF's own preview of its bytes.
                        let checked = await checkCoachDraft(start)
                        guard gen == accountGeneration else { return false }
                        coachStart = start
                        coachDraftCheck = checked
                        setupError = Words.Version.outOfDateCard
                        return false
                    }
                    // Shown = signed: a batch that can't be written as its own canonical JSON (a number past 2^53 − 1, say) can't
                    // be the one checked, so the start is out of date and nothing is sent, never an error. (A draft like that
                    // never has a passed check, above.)
                    if let connect = start.connect, (try? JCS.canonical(connect.body)) == nil {
                        setupError = Words.Version.outOfDateCard
                        return false
                    }
                    // Shown = signed, for every start with a draft, as Android's: only bytes whose check, made against KIFF's own
                    // preview when this read was drawn, passed. With none for them (the start changed, or wasn't drawn), it's
                    // checked now and drawn again as out of date, and nothing is sent.
                    if start.draft != nil, coachDraftSigns(start) == nil {
                        let checked = await checkCoachDraft(start)
                        guard gen == accountGeneration else { return false }
                        coachStart = start
                        coachDraftCheck = checked
                        setupError = Words.Version.outOfDateCard
                        return false
                    }
                    // One Face ID, the one just asked: Coach's tools and its draft with its Cards.
                    coachStart = start
                    setupTaf = try await startCoachTogether(start, tenant: tenant, gen: gen)
                } else {
                    let draft = try await kiff.submitNoToolsDraft(agentID: Self.setupAgent, label: "Setup")
                    guard gen == accountGeneration, let secret = draft.claimSecret else {
                        setupError = Words.Kiff.kiffDidNotAnswerExpected
                        return false
                    }
                    setupTaf = try await cloud.startSetup(draftID: draft.id, claimSecret: secret)
                }
            } catch {
                guard gen == accountGeneration else { return false }
                setupError = Words.Coach.couldntStart(why: error.localizedDescription)
                return false
            }
        }
        await refreshConnections()
        await loadSetupThread()
        // A first Start ends on the step that asks for Coach's tools, behind its own Face ID
        // (docs/coach.md): nothing is given inside this one.
        await loadCoachTools()
        if gen == accountGeneration, coachTools?.toGive == true { coachToolsAsked = true }
        return true
    }

    /// Coach's first start as tafs cloud built it, under the Face ID that confirmed Start: the
    /// tools batch and Coach's draft, each built in full with one `signed_at`, signed once by the
    /// approval key over both hashes (`kiff.requests.v1`); the batch goes first, the draft once the
    /// batch answered, then tafs cloud claims the draft's key. With every tool connected, the draft
    /// goes alone. A draft KIFF refuses after the batch went in is started again from the next read,
    /// which carries the draft alone, under a new Face ID: never the pair again.
    /// Coach's own control server, as this app reaches tafs cloud: the address every connection of Coach's tools batch must
    /// name (`CardStepCheck.batchMatches`).
    var coachMCP: String { cloud.baseURL.appendingPathComponent("v1/mcp").absoluteString }

    /// Coach's first start as this phone checked it (`SignCheck`): the bytes the approval signs and what KIFF's preview made of them.
    struct CoachDraftCheck: Equatable {
        let bytes: Data
        let connections: Data?
        let out: SignCheck.Out
    }

    /// Checks `start`'s draft against KIFF's own preview of its exact bytes: with its batch, `previewBatch` over both; alone,
    /// `previewDraft`. A preview that fails is a refusal ("preview"), and nothing is signed. Nil when there's no draft.
    func checkCoachDraft(_ start: TafsCloud.CoachStart) async -> CoachDraftCheck? {
        guard let draft = start.draft, let bytes = try? JCS.canonical(draft.body) else { return nil }
        let connections = start.connect.flatMap { try? JCS.canonical($0.body) }
        let preview: Data?
        if start.together, let connections {
            preview = try? await kiff.previewBatch(connections: connections, draft: bytes)
        } else {
            preview = try? await kiff.previewDraft(bytes)
        }
        return CoachDraftCheck(bytes: bytes, connections: connections,
                               out: SignCheck.draft(bytes, preview: preview, expected: .init(agent: start.agentID)))
    }

    /// KIFF's lines for `start`'s draft when this phone's check of its exact bytes (and its batch's) passed; nil, and nothing is
    /// drawn as signed nor signed, otherwise. As drawn (`Offering.visible`): the check holds KIFF's raw
    /// lines, but no direction character in one may reorder what the person reads before signing, and a Card with nothing
    /// visible left is unworded, so nothing is drawn as signed nor signed.
    func coachDraftSigns(_ start: TafsCloud.CoachStart) -> [[String]]? {
        guard let check = coachDraftCheck, case .sign(let raw) = check.out, let draft = start.draft,
              (try? JCS.canonical(draft.body)) == check.bytes,
              start.connect.flatMap({ try? JCS.canonical($0.body) }) == check.connections else { return nil }
        return Self.drawnCardLines(raw)
    }

    /// KIFF's checked lines as the Card step draws them: each through `Offering.visible`; nil when a Card has none left.
    nonisolated static func drawnCardLines(_ raw: [[String]]) -> [[String]]? {
        let lines = raw.map { $0.compactMap(Offering.visible) }
        return lines.contains(where: \.isEmpty) ? nil : lines
    }

    /// What a first start signs, as the bytes tafs cloud wrote: each request's method, path and body, in order.
    static func startBodies(_ start: TafsCloud.CoachStart) -> [Data] {
        start.requests.flatMap { [Data($0.id.utf8), Data($0.method.utf8), Data($0.path.utf8), $0.body] }
    }

    /// `asked`: a computer's ask for this step, whose stored batch goes byte for byte and names the ask (approveCoachToolsAsk).
    private func startCoachTogether(_ start: TafsCloud.CoachStart, tenant: String, gen: Int, asked: Ask? = nil) async throws -> TafsCloud.CloudTaf? {
        guard let draftRequest = start.draft else { return nil }
        if KIFFClient.cardsUnworded(body: draftRequest.body, drawn: draftRequest.cards.map(\.lines)) { throw KIFFClient.CardWordsMissing() }
        let draft: KIFFClient.AgentDraft
        if start.together, let connectRequest = start.connect {
            guard let sent = try await sendTogether(connectRequest, draftRequest, draftBody: try JCS.canonical(draftRequest.body),
                                                    batchBody: asked.map { Data($0.body.utf8) }, ask: asked?.id,
                                                    tenant: tenant, gen: gen) else { return nil }
            draft = sent
        } else {
            draft = try await kiff.submitDraftAnswered(try JCS.canonical(draftRequest.body))
        }
        guard gen == accountGeneration else { return nil }
        guard let secret = draft.claimSecret else { throw KIFFClient.KIFFError.server(status: 0, message: Words.Kiff.kiffDidNotAnswerExpected) }
        let started = try await cloud.startSetup(draftID: draft.id, claimSecret: secret)
        guard gen == accountGeneration else { return nil }
        coachStart = nil
        return started
    }

    /// The tools batch and a Cards' draft, as tafs cloud built them, each in full with one
    /// `signed_at`, signed once by the approval key over both hashes (`kiff.requests.v1`), under
    /// the Face ID that just confirmed the step: the batch first, the draft once it answered.
    /// `draftBody`: the exact bytes to sign for the draft when they're the ones a shown = signed check passed (Coach's first
    /// start, its canonical form); nil signs the draft as tafs cloud wrote it.
    private func sendTogether(_ connectRequest: TafsCloud.CoachStart.Request, _ draftRequest: TafsCloud.CoachStart.Request,
                              draftBody: Data? = nil, batchBody: Data? = nil, ask: String? = nil, tenant: String, gen: Int) async throws -> KIFFClient.AgentDraft? {
        let signedAt = SigningTime.next()
        let batch = try kiff.prepare(method: connectRequest.method, path: connectRequest.path, body: batchBody ?? connectRequest.body, gateway: true,
                                     signedAt: signedAt)
        let cards = try kiff.prepare(method: draftRequest.method, path: draftRequest.path, body: draftBody ?? draftRequest.body, gateway: false,
                                     signedAt: signedAt)
        let batchHash = RequestsTogether.hash(batch.message), cardsHash = RequestsTogether.hash(cards.message)
        let signature = try signer.signApprovalConfirmed(RequestsTogether.message(tenant: tenant, signedAt: signedAt, batchHash, cardsHash))
        try await kiff.connectBatch(batch, signatureHeader: RequestsTogether.header(signedAt: signedAt, signature: signature, with: cardsHash), ask: ask)
        guard gen == accountGeneration else { return nil }
        return try await kiff.submitDraft(cards, signatureHeader: RequestsTogether.header(signedAt: signedAt, signature: signature, with: batchHash))
    }

    /// tafs cloud's thread, with what the owner sent that it doesn't have yet, by the rule
    /// both chats share (SentMessages).
    private func withSent(_ thread: SetupThread) -> SetupThread {
        let (messages, waiting) = SentMessages.merge(thread.messages, sent: setupSent, steering: thread.steering, now: clock())
        setupSent = waiting
        var out = thread
        out.messages = messages
        return out
    }

    /// Sends the owner's words to Setup; the thread is then reloaded as it answers.
    @discardableResult
    func sendSetup(_ text: String) async -> Bool { await deliverSetup(text) == .sent }

    /// What a send did with a message: sent it, kept it in the thread as not sent (it
    /// was tried and failed), or didn't try (nothing to send, too long, or busy).
    enum Delivery {
        /// `gone`: not taken, and the account it was written in is gone (signed out, or another one in): nothing comes
        /// back, so one person's words never reach another's box. (Another conversation open is `notTried`: the words go
        /// back to their own conversation's box, taken at Send, never the one on screen.)
        case sent, kept, notTried, gone

        /// What the person feels as their Send ends (Haptics): sent, a success tick; tried and
        /// kept unsent, a warning; not tried (nothing to send, busy), nothing more than the press.
        var feel: Haptics.Kind? {
            switch self {
            case .sent: return .success
            case .kept: return .warning
            case .notTried: return nil
            case .gone: return nil
            }
        }
    }

    /// A send to Coach that went through ticks (Haptics), whichever way it went; one kept unsent warns.
    private func deliverSetup(_ text: String, files: [TafsCloud.AttachmentRef] = [], messageID: UUID = UUID()) async -> Delivery {
        let delivery = await deliverSetupOnce(text, files: files, messageID: messageID)
        Haptics.play(delivery.feel)
        return delivery
    }

    /// `messageID`: the message's own id, as a taf's chat sends it. None goes with an improvement's first message.
    private func deliverSetupOnce(_ text: String, files: [TafsCloud.AttachmentRef], messageID: UUID) async -> Delivery {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty || !files.isEmpty, text.count <= Self.chatLimit, let s = setupTaf, !setupSending else { return .notTried }
        // An improvement's first message carries no files: tafs cloud adds the taf's context to it.
        if !files.isEmpty, setupImproving != nil { return .notTried }
        // A var: a new chat tafs cloud started for this message is still this send's (`followNewSetupChat`).
        var conversation = setupConversationGeneration
        // A new conversation's first message: left before tafs cloud names it, its box waits under this send's key.
        let wasFresh = setupFresh, box = takeSetupBox()
        setupSending = true
        defer { if conversation == setupConversationGeneration { setupSending = false } }
        let gen = accountGeneration
        setupEnded = nil
        // Shown at once, the way it was sent (kiff/tafs#82), until tafs cloud's copy takes its place.
        // Stamped no earlier than the thread's latest item: Setup's messages carry tafs
        // cloud's time, so a phone clock a little behind would place it above them.
        let mine = TafsCloud.ChatMessage(at: SentMessages.stamp(after: setupThread.items.map(\.at).max(), now: clock()),
                                         from: .owner, text: text, session: "pending", attachments: files)
        setupSent.append(mine)
        setupThread.messages.append(mine)
        do {
            // An improvement's first message goes through tafs cloud, which adds the taf's
            // context (kiff/tafs#107); the conversation goes on as any other.
            if let improving = setupImproving {
                // tafs cloud answers once it has read the taf's context from KIFF: Setup is
                // at work from the send, so the dots show under the message (kiff/tafs#138, 37).
                setupAwaiting = clock()
                let sent: TafsCloud.Sent
                do {
                    sent = try await cloud.improve(improving.id, text: text)
                } catch {
                    if conversation == setupConversationGeneration { setupAwaiting = nil }
                    throw error
                }
                // tafs cloud took it: it's sent, whatever is on screen or signed in by now, and never comes back to be sent twice.
                guard gen == accountGeneration, conversation == setupConversationGeneration else {
                    if gen == accountGeneration, wasFresh { moveSetupBox(from: currentSetupBox(box), to: "chat:" + sent.session) }
                    return .sent
                }
                setupImproving = nil
                if let id = sent.message?.id { markSetupSent(mine.id, serverID: id) }
                settleSetupChat(sent.session)
                await loadSetupThread()
                return .sent
            }
            // Streamed, so Setup's words show as it writes them (#60); sent plainly
            // when the stream can't open.
            if let events = try await openStream(s.id, text: text, to: setupTarget, files: files, messageID: messageID) {
                // tafs cloud took it: sent, whatever is on screen or signed in by now.
                guard gen == accountGeneration, conversation == setupConversationGeneration else {
                    if gen == accountGeneration, wasFresh { nameLeftSetupBox(box, from: events, gen: gen) }
                    return .sent
                }
                setupAwaiting = clock()
                setupStreamWorks = true
                setupLiveBefore = Set(setupThread.items.map(\.id))
                setupAnsweredCard = SetupThread.Answer(text).map { cardRef($0.id) }
                setupLive = LiveAnswer(started: clock())
                let sentID = mine.id
                setupStream = Task { await self.followSetupStream(events, text: text, gen: gen, conversation: conversation, sent: sentID) }
                return .sent
            }
            let sent = try await cloud.sendMessage(s.id, text: text, to: setupTarget, files: files, messageID: messageID)
            // tafs cloud took it: sent, whatever is on screen or signed in by now.
            guard gen == accountGeneration, conversation == setupConversationGeneration else {
                if gen == accountGeneration, wasFresh { moveSetupBox(from: currentSetupBox(box), to: "chat:" + sent.session) }
                return .sent
            }
            settleSetupChat(sent.session)
            if followNewSetupChat(sent.session, newSession: sent.newSession, sent: mine.id) { conversation = setupConversationGeneration }
            if let id = sent.message?.id { markSetupSent(mine.id, serverID: id) }
            setupAwaiting = clock()
            await loadSetupThread()
            return .sent
        } catch let e as TafsCloud.CloudError where e.code == TafsCloud.aiConsentRequired {
            // Refused for want of the AI-data consent: its screen says why, and the message goes
            // back in the composer, with no Not sent row, to send once it's allowed.
            // Not taken. Another account in by now: nothing comes back to its box.
            guard gen == accountGeneration else { return .gone }
            // Not taken, and another conversation open by now: the caller gives its words back to their own box, taken at
            // Send, never this one.
            guard conversation == setupConversationGeneration else { return .notTried }
            setupSent.removeAll { $0.id == mine.id }
            setupThread.messages.removeAll { $0.id == mine.id }
            return .notTried
        } catch let e as TafsCloud.CloudError where Self.waitsForCredits(e) != nil {
            // Coach past its fair use waits as the tafs do: its words, the message kept to send later.
            // Not taken. Another account in by now: nothing comes back to its box.
            guard gen == accountGeneration else { return .gone }
            // Not taken, and another conversation open by now: the caller gives its words back to their own box, taken at
            // Send, never this one.
            guard conversation == setupConversationGeneration else { return .notTried }
            setupSent.removeAll { $0.id == mine.id }
            setupThread.messages.removeAll { $0.id == mine.id }
            setupError = Self.waitsForCredits(e)
            setupPlanNeeded = Self.planNeeded(e)
            return .notTried
        } catch {
            // Not taken. Another account in by now: nothing comes back to its box.
            guard gen == accountGeneration else { return .gone }
            // Not taken, and another conversation open by now: the caller gives its words back to their own box, taken at
            // Send, never this one.
            guard conversation == setupConversationGeneration else { return .notTried }
            setupSent.removeAll { $0.id == mine.id }
            setupThread.messages.removeAll { $0.id == mine.id }
            if !files.isEmpty {
                // Left with the composer, files and all.
                fileNotices[Self.setupFiles] = error.localizedDescription
                return .notTried
            }
            // An improvement's first message went under no id, so Retry gives it one of its own.
            setupUnsent.append(UnsentMessage(text: text, why: error.localizedDescription, at: clock(), halted: Self.haltOf(error),
                                             messageID: setupImproving == nil ? TafsCloud.messageID(messageID, after: error) : nil))
            return .kept
        }
    }

    /// The composer's Send: now, or, while Coach is at work, to its run, once, with `hold`
    /// (docs/chat.md), as a taf's chat and Android do: what the run doesn't take, tafs cloud
    /// holds and sends once Coach is done; a second message joins what waits. True once the
    /// message is taken: sent, written to the run, held, or kept in the thread as not sent.
    /// False leaves it with the composer: nothing to send, no run to write to yet, more than
    /// tafs cloud holds, or no Setup.
    /// `messageID`: Retry's, the id its message was first sent under; a new message gets its own.
    @discardableResult
    func submitSetup(_ text: String, files: [TafsCloud.AttachmentRef] = [], messageID: UUID? = nil) async -> Bool {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let messageID = messageID ?? UUID()
        // No internet: words wait in this conversation and go once it's back, to this conversation, whichever is open then
        // (`sendWaitingCoach`); one with files stays in the composer, under the line that says why.
        if mode == .kiff, offline, setupStarted {
            guard files.isEmpty, !text.isEmpty else { return false }
            // Too long says so, as a taf's chat does (`waitForInternet`), and stays in the box.
            guard text.count <= Self.chatLimit else { setupError = Words.Chat.tooLong(count: Self.chatLimit); return false }
            waitingCoach.append(WaitingCoachMessage(id: messageID, text: text, box: setupBoxKey, target: setupTarget, account: accountGeneration))
            return true
        }
        // What the send belongs to is taken before its first wait (Coach's start): if another conversation is opened
        // meanwhile (Improve on another taf), nothing goes, and the words stay; if another account is in by then,
        // nothing comes back to its box (true: there's nothing to put back).
        let account = accountGeneration, from = setupConversationGeneration
        // Words first (docs/ios-app.md): on a phone where Coach isn't started, Send starts it,
        // behind its one prompt, and then sends. A Start that's cancelled or fails sends
        // nothing: the words stay with the composer.
        if !setupStarted {
            guard !text.isEmpty || !files.isEmpty else { return false }
            // Coach talks first: its agent alone starts with no Face ID prompt, then the words go.
            if coachTalksFirst {
                let started = await startSetup()
                guard account == accountGeneration else { return true }
                // Another conversation opened while Coach started: nothing is sent, and the words go back to their own box.
                guard from == setupConversationGeneration else { return false }
                guard started, setupTaf != nil else { return false }
                return await deliverSetup(text, files: files, messageID: messageID) != .notTried
            }
            // A phone that can't approve yet starts nothing and is asked nothing: the words stay.
            guard !approvalBlocked else { return false }
            if coachStart?.oneScreen == true {
                // tafs cloud's first start, on Start's own screen: what's signed is drawn above the
                // box, so Send signs it, under the one Face ID, then sends.
                _ = await giveCoachTools()
                guard account == accountGeneration else { return true }
                guard setupStarted else { return false }
            } else if coachStart?.startable == true {
                // A tafs cloud from before Start's words: the step that shows what Coach is given
                // opens first, and its one button starts Coach. The words stay in the composer.
                coachToolsAsked = true
                return false
            } else {
                let started = await startSetup()
                guard account == accountGeneration else { return true }
                guard started else { return false }
            }
            // Another conversation opened while Coach started: nothing is sent, and the words go back to their own box,
            // taken at Send, never the one on screen.
            guard from == setupConversationGeneration else { return false }
        }
        // A message with files goes as a message of its own (kiff/tafs#209): the composer sends it once Setup is done.
        if !files.isEmpty { return await deliverSetup(text, files: files, messageID: messageID) != .notTried }
        guard !text.isEmpty else { return false }
        if setupThinking || setupSending {
            // The message that starts Coach's run is still on its way: no run yet, so it stays in the composer.
            guard let s = setupTaf, let run = setupLive?.run ?? setupThread.workingRun else { return false }
            let conversation = setupConversationGeneration
            do {
                switch try await cloud.steer(s.id, run: run, text: text, messageID: messageID) {
                case .taken(let status):
                    // Signed out or moved on by now: nothing is written into another account's or conversation's thread.
                    guard account == accountGeneration, conversation == setupConversationGeneration else { return true }
                    // Shown at once, as the run now holds it; the next read says the same.
                    let current = setupThread.steering.flatMap { $0.run == run ? $0 : nil }
                    setupThread.steering = TafsCloud.Steering(
                        run: run, status: status, untaken: (current?.untaken ?? []) + [TafsCloud.Steering.Message(text: text, at: clock())],
                        held: current?.held, notSent: current?.notSent ?? [])
                case .kept(let sent, let held):
                    // Signed out or moved on by now: nothing is written into another account's or conversation's thread.
                    guard account == accountGeneration, conversation == setupConversationGeneration else { return true }
                    // tafs cloud holds what the run didn't take, for this chat, and sends it once Coach is done.
                    let current = setupThread.steering
                    setupThread.steering = TafsCloud.Steering(
                        run: current?.run ?? run, status: current?.status ?? "RUNNING", untaken: current?.untaken ?? [],
                        held: held, notSent: current?.notSent ?? [])
                    // Sent already: the new run is in the thread.
                    if sent != nil {
                        setupAwaiting = clock()
                        await loadSetupThread()
                    }
                }
                return true
            } catch let e as TafsCloud.CloudError where e.code == "held_full" {
                guard account == accountGeneration else { return true }
                // Another conversation open by now: the words go back to their own box, never that one's.
                guard conversation == setupConversationGeneration else { return false }
                // More than tafs cloud holds: nothing is cut, the words stay in the composer, with tafs cloud's why.
                setupError = e.message
                return false
            } catch let e as TafsCloud.CloudError where Self.waitsForCredits(e) != nil {
                guard account == accountGeneration else { return true }
                // Another conversation open by now: the words go back to their own box, never that one's.
                guard conversation == setupConversationGeneration else { return false }
                setupError = Self.waitsForCredits(e)
                setupPlanNeeded = Self.planNeeded(e)
                return false
            } catch let e as TafsCloud.CloudError where e.code == TafsCloud.aiConsentRequired {
                guard account == accountGeneration else { return true }
                // Another conversation open by now: the words go back to their own box, never that one's.
                guard conversation == setupConversationGeneration else { return false }
                // The consent's screen says why; the words stay in the composer.
                return false
            } catch {
                // Not reached. Another account in by now: nothing of it stays. Another conversation opened meanwhile: its
                // row belongs to the one it was written in, so it isn't added here, and the words go back to the box.
                guard account == accountGeneration else { return true }
                guard conversation == setupConversationGeneration else { return false }
                // It stays in the thread as not sent, with why and Retry; never resent on its own.
                setupUnsent.append(UnsentMessage(text: text, why: error.localizedDescription, at: clock(), halted: Self.haltOf(error),
                                                 messageID: TafsCloud.messageID(messageID, after: error)))
                return true
            }
        }
        return await deliverSetup(text, messageID: messageID) != .notTried
    }

    /// What Coach's run never got to, as its thread says, shown once as not sent, with why and
    /// Retry, which sends it as a new message (docs/chat.md): tafs cloud's `not_sent`, in its words.
    /// tafs cloud sends the rest itself, so nothing here is sent on its own.
    private func settleSetupSteering() {
        guard let s = setupThread.steering, !s.notSent.isEmpty else { return }
        func key(_ m: TafsCloud.Steering.NotSent) -> String {
            let digest = SHA256.hash(data: Data("coach|\(s.run)|\(m.at.timeIntervalSince1970)|\(m.text)".utf8))
            return digest.map { String(format: "%02x", $0) }.joined()
        }
        let fresh = s.notSent.filter { !setupSettled.contains(key($0)) && !(remembered?.stringArray(forKey: Self.settledKey) ?? []).contains(key($0)) }
        guard !fresh.isEmpty else { return }
        // Shown: dealt with in memory only, until Retry, Edit or Delete takes it.
        setupSettled.formUnion(fresh.map(key))
        for m in fresh { setupUnsent.append(UnsentMessage(text: m.text, why: m.why, at: clock(), settle: key(m))) }
    }

    /// Coach's `not_sent` messages shown in this launch, by hash.
    private var setupSettled: Set<String> = []

    /// Sends a message that didn't go through again; an answer's card goes quiet again.
    /// It stays where it was until it's sent or queued: a send that fails puts it back
    /// with the new why, and one that can't start (too long to join the queue) leaves it.
    func retrySetup(_ message: UnsentMessage) async {
        guard !setupSending, let at = setupUnsent.firstIndex(where: { $0.id == message.id }) else { return }
        let answer = SetupThread.Answer(message.text)
        // The card was answered since: sending this too would answer it twice.
        if let answer, setupThread.answer(to: answer.id) != nil {
            setupUnsent.remove(at: at)
            rememberTaken(message)
            return
        }
        setupUnsent.remove(at: at)
        let left = setupUnsent.count
        if let answer { answered.insert(cardRef(answer.id)) }
        // The row is the conversation's it was written in, and the account's: taken before the wait.
        let account = accountGeneration, from = setupConversationGeneration, box = setupBoxKey
        let taken = await submitSetup(message.text, messageID: message.messageID)
        // Signed out meanwhile: nothing of this person's stays for whoever comes next.
        guard account == accountGeneration else { return }
        // Another conversation by now: "true" only says nothing comes back there. The row was the conversation left's; it
        // isn't marked taken, and its card is free to answer again.
        guard from == setupConversationGeneration else {
            if let answer { answered.remove(cardRef(answer.id)) }
            // Not taken: a message's words go back to the box it came from; an answer to a card stays the card's.
            if !taken, answer == nil { giveBackSetup(message.text, to: box) }
            return
        }
        if !taken {
            // Not taken at all (too long to join the queue, or no Setup): back in its place, in its own conversation only;
            // one opened meanwhile never shows it.
            if let answer { answered.remove(cardRef(answer.id)) }
            guard from == setupConversationGeneration else { return }
            setupUnsent.insert(message, at: min(at, setupUnsent.count))
        } else if setupUnsent.count > left {
            // Tried and kept again as not sent: its card can be answered again, and the new row
            // is still owed, so it carries its hash on.
            if let answer { answered.remove(cardRef(answer.id)) }
            if message.settle != nil { setupUnsent[setupUnsent.count - 1].settle = message.settle }
        } else {
            rememberTaken(message)
        }
    }

    /// Drops a message that didn't go through; an answer's card can be answered again.
    func discardUnsent(_ message: UnsentMessage) {
        setupUnsent.removeAll { $0.id == message.id }
        if let answer = SetupThread.Answer(message.text) { answered.remove(cardRef(answer.id)) }
        rememberTaken(message)
    }

    /// Takes a message that didn't go through out of Setup's thread, to change it in the
    /// composer (kiff/tafs#476): its words as the owner reads them, or nil when it's gone
    /// already. An answer's card can be answered again, on the card.
    func editUnsent(_ message: UnsentMessage) -> String? {
        guard setupUnsent.contains(where: { $0.id == message.id }) else { return nil }
        discardUnsent(message)
        return setupThread.ownerWords(message.text)
    }

    /// The words of the button under Coach's failed run, or none: only where tafs cloud's thread says sending the message
    /// again is safe (`failed.retry`, for that run), as a taf's chat (`chatRetryLabel`).
    var setupRetryLabel: String? {
        guard case .failed? = setupEnded, setupEndedRetry != false, let failed = setupThread.failed, failed.retry,
              setupEndedRun == nil || setupEndedRun == failed.run else { return nil }
        return failed.retryLabel ?? Words.Chat.retry
    }

    /// Retry on Coach's run that failed: its message is sent again, only where `setupRetryLabel` offers it.
    func retrySetupRun() async {
        guard setupRetryLabel != nil, case .failed(let text) = setupEnded else { return }
        setupEnded = nil
        await submitSetup(text)
    }

    /// Setup's answer as it is written (#60): its text so far in this turn, and what it is
    /// doing in plain words. Nil when nothing streams.
    struct LiveAnswer: Equatable {
        var text = ""
        var activity: String?
        /// The chat the message went into, as the stream says: what Stop stops.
        var session: String?
        /// The run answering it, as the stream says: what a message written meanwhile goes to.
        var run: String?
        /// A taf's answer so far, in the order it came (kiff/tafs#206): its words up to each
        /// tool call, and where KIFF held a call. `text` is the part being written now. The
        /// answer only grows: nothing shown is redrawn while it streams.
        var parts: [ReplyPart] = []
        /// When it started: the time its words are shown under.
        var started = Date()
        /// The summary so far of what it's thinking now (kiff/tafs#285); cleared once it writes.
        /// Never drawn: the live line says what it's doing.
        var thinking = ""
        /// tafs cloud's live line, once its stream sends one (docs/chat.md, "The live line").
        var state: LiveState?
        /// The tools it called in this answer, in order, and how each went (kiff/tafs#285).
        var steps: [LiveStep] = []

        /// The live line, as Android draws it (`Chat.liveLine`): tafs cloud's while its stream
        /// sends one, else the step in progress (`current`, in its words), else "Writing…" or
        /// "Thinking…". The thinking text is never in it.
        func line(current: String?) -> String {
            state?.line ?? current ?? (text.isEmpty ? Words.Chat.thinking : Words.Chat.writing)
        }

        /// A tool call begins: shown as a step, in its words. Show draws in the chat itself.
        mutating func began(_ tool: String, words: String?, call: String?) {
            guard tool != "show" else { return }
            // A call the stream sends again (a run picked back up can replay its steps) keeps
            // the status it has: a finished step never goes back to running (the 859 test).
            if let call, steps.contains(where: { $0.call == call }) { return }
            steps.append(LiveStep(call: call, tool: tool, words: words))
        }

        /// A run went on after a pause: its answer so far is the thread's, with its work, and
        /// what follows starts afresh.
        mutating func newPart() {
            text = ""; parts = []; steps = []; activity = nil; thinking = ""; state = nil
        }

        /// A call ended: the step it began, or the latest still running when the stream
        /// didn't say which (a held call).
        mutating func ended(_ call: String?, _ status: LiveStep.Status) {
            let i = call.flatMap { c in steps.lastIndex { $0.call == c } } ?? steps.lastIndex { $0.status == .running }
            if let i { steps[i].status = status }
        }
    }

    /// One tool call of an answer as it streams (kiff/tafs#285).
    /// tafs cloud's live line: what the taf does now, in its state and, while working, its words.
    struct LiveState: Equatable {
        var state: String
        var words: String?

        /// The line in words, as Android draws it (`Chat.stateLine`): the step's or the note's
        /// own while working, else what the state is. None at `done`. A state the app doesn't
        /// know reads as thinking.
        var line: String? {
            switch state {
            case "done": return nil
            case "working": return words.map { "\($0)…" } ?? Words.Chat.working
            case "waiting_for_you": return Words.Chat.waitingForYou
            default: return Words.Chat.thinking
            }
        }
    }

    struct LiveStep: Equatable {
        enum Status: Equatable {
            case running, done, error, held
            /// Refused back unmade: an act sent beside a read, so nothing reached KIFF or
            /// the tool. Not a failure; the taf reads first and makes it again.
            case notMade

            /// A `step` event's status: "done", "error" or "not_made".
            init(stream: String) {
                switch stream {
                case "error": self = .error
                case "not_made": self = .notMade
                default: self = .done
                }
            }
        }
        let call: String?
        let tool: String
        /// What it's doing, in the owner's words; nil shows the tool's own.
        let words: String?
        var status: Status = .running
    }

    /// A finished piece of a taf's streamed answer.
    enum ReplyPart: Equatable {
        case text(String)
        /// KIFF held the call made here: its decision's id and the call's.
        case held(exception: String, invocation: String)
    }
    @Published private(set) var setupLive: LiveAnswer?
    /// The thread's items when the answer streaming now was asked for: what's new since is
    /// this answer's, and its work block goes before the first of them, as in a taf's chat
    /// (the 870 test).
    private(set) var setupLiveBefore: Set<String> = []
    /// The card whose answer started the answer streaming now: the chat pins it to the top,
    /// as a typed message is (the 870 test).
    @Published private(set) var setupAnsweredCard: String?
    /// Whether a stream has opened here: answers then show as written, not revealed.
    @Published private(set) var setupStreamWorks = false
    private(set) var setupStream: Task<Void, Never>?

    /// Opens a chat's stream: tafs cloud's, unless a test gives its own.
    var streamOpener: ((String, String) async throws -> AsyncThrowingStream<TafsCloud.StreamEvent, Error>)?

    /// Opens the streamed send, for Setup's chat and a taf's. Nil when the stream couldn't
    /// open and the plain send should take the message (no network to it, tafs cloud
    /// without the route, or failing); a refusal (the flood guard, the role) throws, as
    /// the plain send's would.
    private func openStream(_ id: String, text: String, to target: TafsCloud.ChatTarget = .live,
                            files: [TafsCloud.AttachmentRef] = [], messageID: UUID) async throws -> AsyncThrowingStream<TafsCloud.StreamEvent, Error>? {
        do {
            if let streamOpener { return try await streamOpener(id, text) }
            return try await cloud.streamMessage(id, text: text, to: target, files: files, messageID: messageID)
        } catch let e as TafsCloud.CloudError where (400..<500).contains(e.status) && e.status != 404 && e.status != 408 {
            throw e
        } catch {
            return nil
        }
    }

    /// Setup's words being written now, unless the thread holds them already (kiff/tafs#214,
    /// item 9): `loadSetupThread` sets the thread before it reads the grants and drafts its
    /// cards need, and until the stream clears its bubble the same words would show twice.
    var setupLiveText: String {
        guard let live = setupLive else { return "" }
        return Self.alreadyRecorded(live.text, session: live.session, started: live.started, in: setupThread.messages) ? "" : live.text
    }

    /// Draws the stream: text into the live bubble; at each tool call or component the
    /// turn's words are recorded, so the thread is reloaded and the bubble starts again.
    /// A stream that drops leaves the conversation to show the rest, as it does without one.
    private func followSetupStream(_ events: AsyncThrowingStream<TafsCloud.StreamEvent, Error>, text: String, gen: Int,
                                   conversation: Int, sent: String? = nil) async {
        // The answer follows the new chat tafs cloud started for the message (`followNewSetupChat`).
        var conversation = conversation
        var ended: String?
        var whyFailed: String?
        var retryAfter: Bool?
        // Coach paused on a card its person answers: Needs you is read once then, so its row
        // and badge come while the chat is still open, not after it closes.
        var waitsOnYou = false
        do {
            for try await e in events {
                guard gen == accountGeneration, conversation == setupConversationGeneration else { return }
                switch e {
                case .session(let session, let newSession, let run, let message, _):
                    if followNewSetupChat(session, newSession: newSession, sent: sent) { conversation = setupConversationGeneration }
                    setupLive?.session = session
                    if let run { setupLive?.run = run }
                    settleSetupChat(session)
                    if let sent, let message { markSetupSent(sent, serverID: message) }
                case .text(let t):
                    setupLive?.text += t
                    setupLive?.thinking = ""
                case .thinking(let t):
                    setupLive?.thinking += t
                case .state(let state, let words):
                    setupLive?.state = LiveState(state: state, words: words)
                    waitsOnYou = Self.stillWaitsOnYou(waitsOnYou, state: state)
                case .activity(let tool, let step, let call):
                    // The step shows at once; the thread then picks up the words written so far.
                    let words = step ?? Self.activityWords(tool)
                    setupLive?.activity = words
                    setupLive?.began(tool, words: words, call: call)
                    await loadSetupThread()
                    guard gen == accountGeneration, conversation == setupConversationGeneration else { return }
                    setupLive?.text = ""
                case .step(let call, let status):
                    setupLive?.ended(call, LiveStep.Status(stream: status))
                case .component, .said:
                    await loadSetupThread()
                    guard gen == accountGeneration, conversation == setupConversationGeneration else { return }
                    setupLive?.text = ""
                case .part:
                    // It went on after a pause: what came before is the thread's, with its work,
                    // and the steps start again (the 870 test, as in a taf's chat).
                    await loadSetupThread()
                    guard gen == accountGeneration, conversation == setupConversationGeneration else { return }
                    setupLive?.newPart()
                    setupLiveBefore = Set(setupThread.items.map(\.id))
                case .end(let status, _, _, _, let words, let retry):
                    ended = status
                    whyFailed = words
                    retryAfter = retry
                    if status == "PAUSED" { waitsOnYou = true }
                case .held:
                    setupLive?.ended(nil, .held)
                case .broken, .taken:
                    break
                }
            }
        } catch {}
        guard gen == accountGeneration, conversation == setupConversationGeneration else { return }
        // The run is over: Setup is no longer at work, whatever it wrote.
        if ended != nil { setupAwaiting = nil }
        if ended == "ERROR" {
            setupEnded = .failed(retry: text)
            setupEndedRun = setupLive?.run
            setupEndedWhy = whyFailed
            setupEndedRetry = retryAfter
        }
        if ended == "CANCELLED" { setupEnded = .stopped }
        // The recorded answer first, then the live one goes: no gap between them.
        await loadSetupThread()
        guard gen == accountGeneration, conversation == setupConversationGeneration else { return }
        setupLive = nil
        // Paused on a card: Home, and its Needs you, read once now, as a taf's chat does at its end.
        // Any other end (done, stopped, failed) reads it too: a row of this chat that waited on the
        // person goes, with its badge, rather than wait for the next read.
        if Self.readsHomeAtEnd(ended: ended, waitsOnYou: waitsOnYou) { await refresh() }
    }

    /// Whether a Coach run's stream, at its end, reads Home again: when the run ended, however it
    /// ended, or paused on a card. A stream that dropped with no end leaves it to the next read.
    nonisolated static func readsHomeAtEnd(ended: String?, waitsOnYou: Bool) -> Bool {
        waitsOnYou || ended != nil
    }

    /// Whether Coach's run still waits on its person after this live line: `waiting_for_you`
    /// (a card that waits on them, or a held call) says it does; any other line but the last,
    /// `done`, says it went on. One Home read per pause, at the stream's end.
    nonisolated static func stillWaitsOnYou(_ before: Bool, state: String) -> Bool {
        switch state {
        case "waiting_for_you": return true
        case "done": return before
        default: return false
        }
    }

    /// What Setup is doing, in the owner's words, from the tool it calls.
    nonisolated static func activityWords(_ tool: String) -> String? {
        // By its own name, past any prefix the run records it under ("kiff__kiff_draft").
        switch tool.components(separatedBy: "__").last ?? tool {
        case "planque": return Words.Coach.Activity.connection
        case "kiff_draft": return Words.Coach.Activity.card
        case "kiff_card", "kiff_pending": return Words.Coach.Activity.kiff
        case "tafs_state": return Words.Coach.Activity.tafs
        case "taf_run": return Words.Coach.Activity.run
        case "taf_task": return Words.Coach.Activity.task
        case "run_stop": return Words.Coach.Activity.stop
        case "taf_pause": return Words.Coach.Activity.pause
        case "version_try": return Words.Coach.Activity.tryVersion
        case "version_install": return Words.Coach.Activity.installVersion
        case "memory": return Words.Taf.Activity.readingNotes
        case "show": return nil
        default: return Words.Chat.working
        }
    }

    /// How often Setup's thread is reloaded while the chat is open, and for how long
    /// after the owner last wrote (100 × 3 s: five minutes, since setup steps take time).
    var setupPollInterval: UInt64 = 3_000_000_000
    var setupWorkingPollInterval: UInt64 = 1_000_000_000
    var setupPollBudget = 100

    /// When the owner last wrote, until Setup answers: tafs cloud may not see the run yet.
    @Published private(set) var setupAwaiting: Date?

    /// Setup is at work: show it thinking, and offer Stop (kiff/tafs#58).
    var setupThinking: Bool { setupThread.working != nil || setupAwaiting != nil || setupLive != nil }

    /// The wait ends once tafs cloud says Setup is at work (it then says when it stops),
    /// once Setup answered after the owner wrote, or after two minutes with no sign.
    private func settleSetupAwaiting() {
        guard let since = setupAwaiting else { return }
        let answered = setupThread.messages.contains { $0.from == .taf && $0.at >= since } ||
            setupThread.components.contains { $0.firstAt >= since }
        if Self.awaitEnds(working: setupThread.working != nil, answered: answered, steered: setupThread.steering?.waits == true,
                          since: since, now: clock()) { setupAwaiting = nil }
    }

    /// Loads Setup's thread, then reloads it while the chat is open and the owner wrote
    /// recently. Ends when the task is cancelled (the view goes away).
    func followSetup() async {
        await loadSetup()
        var lastOwner: String?
        var polls = 0
        // When a message the run holds was first seen waiting: past the read budget, it's read for chatFollowLimit from then,
        // and no longer (docs/scale.md).
        var steeredSince: Date?
        while !Task.isCancelled {
            // While Setup works, soon after it writes, then slower as the reads go on (never every second for long), with jitter. A card
            // waiting on its grant keeps the base pace: it's read only while it waits, and says so after a minute.
            let base = setupThinking ? setupWorkingPollInterval : setupPollInterval
            // Past the budget, a card waiting only for its answer is read slowly and never stopped (`answerWaitPace`): a yes given
            // on another device takes its buttons away, and the app reads at once when it comes to the front.
            let onlyAnswer = polls >= setupPollBudget && !cardWaitsOnItsGrant && steeredSince == nil && cardWaitsForItsAnswer
            try? await Task.sleep(nanoseconds: PollPace.jittered(onlyAnswer ? answerWaitPace
                : PollPace.setupWait(base: base, afterReads: polls, cardWaits: cardWaitsOnItsGrant)))
            if Task.isCancelled { return }
            // A stream shows what Setup does, and reloads the thread itself, except a card still waiting on
            // its grant: planque can list it after the stream's last read, and a quiet stream reads nothing
            // more, so the poll reads on for it (the iOS side of #1390).
            if setupLive != nil && !cardWaitsOnItsGrant { continue }
            let mine = setupThread.messages.last(where: { $0.from == .owner })?.id
            if mine != lastOwner { lastOwner = mine; polls = 0 }
            // A card whose grant planque hasn't listed yet, or whose Card KIFF hasn't given, keeps the thread
            // read, so both are read again and the card leaves "Reading…", however long ago the owner last wrote.
            // A message the run holds unread is answered later: the thread is read past the budget while it waits, for a
            // bounded time from when it was first seen waiting.
            if setupThread.steering?.waits == true { steeredSince = steeredSince ?? clock() } else { steeredSince = nil }
            let steered = steeredSince.map { clock().timeIntervalSince($0) < chatFollowLimit } ?? false
            guard polls < setupPollBudget || cardWaitsOnItsGrant || steered || cardWaitsForItsAnswer else { continue }
            polls += 1
            await loadSetupThread()
            for taf in knobCardsWaiting { await loadKnob(taf) }
        }
    }

    /// An unanswered approval or sign-in card whose grant, or KIFF's draft of whose Card, this phone hasn't
    /// read yet, shown in the last ten minutes: the thread is read again while it waits, past the poll
    /// budget, so the grant and the draft are read too. A card that names no grant yet waits too: the
    /// thread is read again until it does.
    var cardWaitsOnItsGrant: Bool {
        setupThread.components.contains { shown in
            let c = shown.component
            guard c.type == .approval || c.type == .signIn, setupThread.answer(to: c.id) == nil else { return false }
            // Its grant, or KIFF's draft of its Card, not read yet: Approve waits on both.
            let unread = grantUnread(c) || c.draft.map { setupDrafts[$0] == nil } == true
            return unread && clock().timeIntervalSince(shown.firstAt) < 600
        }
    }

    /// An approval or sign-in card that waits for its person's answer: the thread is read past the poll budget while it waits, so a
    /// yes given on another device takes its buttons away, "Decline" with them. Quick while the person is likely at their phone
    /// (the budget's pace), then every `answerWaitPace`, for as long as the chat is open and the card unanswered (docs/scale.md).
    var cardWaitsForItsAnswer: Bool {
        setupThread.components.contains { shown in
            let c = shown.component
            // Never for a card Coach drew again: the newer one is the card that waits.
            return (c.type == .approval || c.type == .signIn) && setupThread.answer(to: c.id) == nil && !answered.contains(shown.ref)
                && !setupThread.replaced(c.id)
        } || !knobCardsWaiting.isEmpty
    }

    /// The tafs whose change card in Coach's thread still waits for its yes: the dial's draft is that card's version and it
    /// isn't live, or the dial isn't read yet. The thread is read for as long as one waits, and so is that taf's dial, since a
    /// yes given on another device installs the version without a word in the thread: the card's buttons go with it.
    var knobCardsWaiting: [UUID] {
        var seen = Set<UUID>()
        return setupThread.components.compactMap { shown -> UUID? in
            let c = shown.component
            guard c.type == .knob, !setupThread.replaced(c.id), let version = c.version,
                  let taf = c.tafID.flatMap({ tafID(cloud: $0) }) else { return nil }
            // Whether this card waits comes first: a taf changed twice in one chat has a first card live and a second that waits,
            // and only a card that waits takes its taf's place in the list.
            let waits = knobs[taf].map { $0.version != version && $0.draft?.version == version } ?? true
            return waits && seen.insert(taf).inserted ? taf : nil
        }
    }

    /// How often a card waiting only for its answer is read once the budget is spent: two minutes, with jitter.
    var answerWaitPace: UInt64 = 120_000_000_000

    /// How long an open card may wait for its grant before it says it couldn't be read, with Try again,
    /// as Android's `CARD_NOT_READ_MS`.
    static let cardNotReadAfter: TimeInterval = 60

    /// Whether a card's grant isn't read yet: it names none, or planque hasn't listed it.
    private func grantUnread(_ c: SetupComponent) -> Bool {
        // A taf with no app has no grant to read: tafs cloud's checked words are its reading. Without them it still waits,
        // and a minute on it says it couldn't be read, with no Approve.
        if c.isNoApp {
            guard let words = c.noAppWords else { return true }
            // No text of tafs cloud's: KIFF's lines are its reading, so it waits for them as for words.
            return words.text == nil && !(c.draft.flatMap({ setupDrafts[$0] }).map(SetupComponent.cardsInLines) ?? false)
        }
        guard let g = c.grant else { return true }
        return !grants.contains { $0.id == g }
    }

    /// An open approval or sign-in card still waiting for its grant a minute after it was shown: it says it
    /// couldn't be read, with Try again, never "Reading the request…" for ever. The reads go on meanwhile.
    func cardNotRead(_ componentID: String) -> Bool {
        guard let shown = setupThread.components.first(where: { $0.component.id == componentID }) else { return false }
        let c = shown.component
        guard c.type == .approval || c.type == .signIn, setupThread.answer(to: c.id) == nil, grantUnread(c) else { return false }
        guard clock().timeIntervalSince(shown.firstAt) >= Self.cardNotReadAfter else { return false }
        // Once per card: why it couldn't be drawn, so the next "Reading…" is a read of the diagnostics, not a guess.
        if cardsLogged.insert(c.id).inserted {
            DriveDiagnostics.shared.error("approval card not drawn: " + c.notDrawnWhy(listed: grants.map(\.id), draft: c.draft.flatMap { setupDrafts[$0] }))
        }
        return true
    }

    /// The cards whose reason for not being drawn was logged: each once (`cardNotRead`).
    private var cardsLogged: Set<String> = []

    /// Try again, on a card that couldn't be read: the thread, then planque's grants.
    func retryCards() async {
        await loadSetupThread()
        await refreshConnections()
    }

    /// The plan's Stop, and the composer's while Setup works: Setup's current run is cancelled.
    func stopSetup() async {
        // A streamed message's own chat first: polling, which says what is working, waits
        // while it streams, and a new chat isn't the thread's latest yet.
        guard let s = setupTaf, let session = setupLive?.session ?? setupThread.working ?? setupThread.session else { return }
        setupAwaiting = nil
        do {
            try await cloud.stop(s.id, session: session)
            setupEnded = .stopped
        } catch {
            setupError = Words.Work.didNotStop(why: "\(error.localizedDescription)")
        }
        await loadSetupThread()
    }

    /// Where a card stands (kiff/tafs#58): waiting for the owner, at work, or answered
    /// with its outcome.
    /// `askedAgain`: Coach took the card back and asks again with a new one (tafs cloud's settled `asked again` or `rules
    /// first`): neither approved, declined nor failed, and no longer waiting for its person.
    enum CardState: Equatable { case needsYou, working, done, declined, failed(String?), askedAgain }

    /// What an approval made on Coach's card plays as the card reaches `state` (Haptics): approved,
    /// a success tick; failed, a warning. Declined is the person's own choice, and on its way or
    /// back to asking is no outcome yet: nothing.
    nonisolated static func feel(approving state: CardState) -> Haptics.Kind? {
        switch state {
        case .done: return .success
        case .failed: return .warning
        case .needsYou, .working, .declined, .askedAgain: return nil
        }
    }

    /// An approval's or a sign-in's state, from planque's grant, KIFF's draft and the
    /// owner's answer in the thread.
    func setupCardState(_ c: SetupComponent) -> CardState {
        let grant = grants.first { $0.id == c.grant }
        if let g = c.grant, connecting == g { return .working }
        let answer = setupThread.answer(to: c.id)
        if c.type == .approval, approvalFinished(c) { return .done }
        if answer?.text == "declined" || answer?.text == "not now" { return .declined }
        if c.type == .approval, answer?.text == "asked again" { return .askedAgain }
        if let answer, answer.failed { return .failed(answer.why) }
        if c.type == .signIn, answer != nil || grant?.connected == true || grant?.listed == true { return .done }
        // planque's words for its state, never its `reason` (English, for the log).
        if let grant, grant.status == "failed" || grant.status == "disconnected" { return .failed(grant.statusWords.flatMap { $0.trimmingCharacters(in: .whitespaces).isEmpty ? nil : $0 }) }
        return .needsYou
    }

    /// Finished only by its answer in the thread: approved after a signature made on a
    /// phone, or already approved, signed earlier. planque's state alone never finishes it:
    /// a grant connected before this card says nothing of what the owner approved here.
    func approvalFinished(_ c: SetupComponent) -> Bool {
        let grant = grants.first { $0.id == c.grant }
        // planque failed the grant after the owner approved (at connect, or later): the
        // card says so with planque's reason, whatever the answer said.
        if grantsReadFor.contains(c.id), let grant, grant.status == "failed" || grant.status == "disconnected" { return false }
        guard let a = setupThread.answer(to: c.id), !a.failed else { return false }
        return a.text.hasPrefix("approved") || a.text.hasPrefix("already approved")
    }

    /// The card waiting for the owner, if any (kiff/tafs#58): the latest approval they
    /// haven't answered, or a question or sign-in they haven't answered or written past.
    var setupWaiting: ShownComponent? {
        setupThread.asks.last { shown in
            let c = shown.component
            guard !answered.contains(shown.ref) else { return false }
            switch c.type {
            case .approval:
                // A card Coach drew again is history: never the one said to need its person.
                return setupCardState(c) == .needsYou && !setupThread.replaced(c.id)
            case .signIn:
                return setupCardState(c) == .needsYou && !wroteSince(shown.firstAt)
            default:
                return setupThread.answer(to: c.id) == nil && !wroteSince(shown.firstAt)
            }
        }
    }

    /// Whether a card whose grant reads as before it is young enough to read again: Setup
    /// changes the grant within moments of showing it, so a minute covers it.
    private func staleRetry(_ c: SetupComponent) -> Bool {
        guard let shown = setupThread.components.first(where: { $0.id == c.id }) else { return false }
        return clock().timeIntervalSince(shown.firstAt) < 60
    }

    /// Whether planque changed the card's grant after the card first appeared. Asked only of a
    /// later approval of a grant the thread asked about before: the first one's grant is new
    /// with it, and Setup changes a grant it shows again (kiff/tafs#236, item 3).
    func changedSince(_ c: SetupComponent) -> Bool {
        guard let g = c.grant, let grant = grants.first(where: { $0.id == g }),
              let shown = setupThread.components.first(where: { $0.id == c.id }) else { return false }
        let askedBefore = setupThread.components.contains {
            $0.id != c.id && $0.component.type == .approval && $0.component.grant == g && $0.firstAt < shown.firstAt
        }
        guard askedBefore else { return true }
        // No events (an older planque): its state is all there is to go by.
        guard let changed = grant.changedAt else { return true }
        // planque writes seconds and more; tafs cloud's time is the same clock to the second.
        return changed >= shown.firstAt.addingTimeInterval(-1)
    }

    private func wroteSince(_ at: Date) -> Bool {
        setupThread.messages.contains { $0.from == .owner && $0.at > at }
    }

    /// How long a late Decline waits for its reads, as Linux's (`REFUSAL_READS_FOR`): past it, what's known by then decides,
    /// and the no goes as it does today.
    static let lateNoReadsFor: TimeInterval = 4

    /// Waits at most `seconds` for `work`: true when it finished in time. The work itself goes on after that; only the wait ends.
    static func waitAtMost(_ seconds: TimeInterval, _ work: @escaping @MainActor () async -> Void) async -> Bool {
        final class Once { var k: CheckedContinuation<Bool, Never>?; func resume(_ v: Bool) { k?.resume(returning: v); k = nil } }
        return await withCheckedContinuation { (k: CheckedContinuation<Bool, Never>) in
            let once = Once()
            once.k = k
            Task { @MainActor in await work(); once.resume(true) }
            Task { @MainActor in try? await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000)); once.resume(false) }
        }
    }

    /// A no pressed on a card, read first: in the seconds between a yes on the phone and the chat's word of it, no no goes beside
    /// it. The card is taken at the tap (a second tap sends nothing), and the no goes only to the conversation and account it was
    /// pressed in. The chat's answer counts once there is one: a yes that stands sends nothing, one that failed still takes the
    /// no; a card Coach drew again since takes none. Only while the chat has no answer does KIFF's draft speak, read afresh:
    /// `confirming`, `confirmed` or `claimed`, no no. The reads wait `lateNoReadsFor` at most; where they can't be had by then,
    /// the no goes as it does today.
    func declineUnlessAnswered(_ component: SetupComponent) async {
        let ref = cardRef(component.id)
        guard !answered.contains(ref) else { return }
        answered.insert(ref)
        let account = accountGeneration, conversation = setupConversationGeneration, chat = setupChat
        // A chat chosen by the read itself (none was known at the tap: Coach opens on its newest) is the same conversation.
        func same() -> Bool { account == accountGeneration && conversation == setupConversationGeneration && (chat == nil || chat == setupChat) }
        // A card that only connects an app has no draft to ask: its grant, unconnected at the tap and connected after the read,
        // says the yes was given meanwhile.
        let connectedAtTap = component.grant.flatMap { g in grants.first { $0.id == g }?.connected } ?? false
        final class Read { var draft = false }
        let read = Read()
        _ = await Self.waitAtMost(Self.lateNoReadsFor) { [self] in
            await loadSetupThread()
            guard setupThread.answer(to: component.id) == nil else { return }
            // The thread reads planque's grants only in a card's first minute: a card with no draft has them read here.
            if component.grant != nil, component.draft == nil { await refreshConnections() }
            if let id = component.draft { read.draft = await readCardDraft(id) }
        }
        guard same(), !setupThread.replaced(component.id) else { answered.remove(ref); return }
        if let a = setupThread.answer(to: component.id) {
            guard a.failed else { answered.remove(ref); return }
        } else if !connectedAtTap, let g = component.grant, grants.first(where: { $0.id == g })?.connected == true {
            answered.remove(ref)
            return
        } else if read.draft, let id = component.draft,
                  setupDrafts[id]?.signed == true || setupDrafts[id]?.status == "confirming" {
            answered.remove(ref)
            return
        }
        answered.remove(ref)
        // The same conversation, and the same card in it: an id Coach used again in another chat is never answered here.
        guard same(), cardRef(component.id) == ref else { return }
        await answer(component, "declined")
    }

    /// The owner's answer to a card, as data (`POST …/components/{id}/answer`): tafs cloud has
    /// kiff/agents check it against the card, and the run that waited goes on; the phone follows
    /// it, as it does a message's. `text` is the answer as the card gives it ("live", "approved",
    /// "failed: why", a questions card's JSON). A card that doesn't wait any more (409) is read
    /// again; any other failure stays on the card, in the app's words.
    func answer(_ component: SetupComponent, _ text: String) async {
        setupUnsent.removeAll { SetupThread.Answer($0.text)?.id == component.id }
        guard let s = setupTaf, let value = Self.answerValue(component.type, text) else { return }
        let ref = cardRef(component.id)
        // An `agree` is answered only under its confirm's rules notice, drawn with its words: the card offers no Agree
        // otherwise, and nothing else answers one for the owner (`SetupThread.mayOffer`). Its other options always go.
        if component.type == .confirm, text == "agree",
           !(setupThread.components.last(where: { $0.ref == ref }).map { setupThread.mayOffer(text, on: $0) } ?? false) { return }
        answered.insert(ref)
        cardNotes[component.id] = nil
        let shown = setupThread.components.last { $0.ref == ref }
        let session = shown?.session
        // An Agree over KIFF's rows names the rows drawn; a 409 (they changed, or there are none) reads the thread again.
        let rowsDigest = text == "agree" ? shown.flatMap { setupThread.notice(agreedBy: $0)?.rowsDigest } : nil
        let gen = accountGeneration
        // An Agree, and only an Agree, carries a fresh signed read of planque's grants (docs/coach.md, the rows): tafs cloud
        // rebuilds KIFF's rows from it; without it an Agree over rows is `rows_none`.
        var proof: String?
        if text == "agree", rowsDigest != nil, planqueReady, sessionHasKey {
            let signer = self.signer
            planque.tenant = kiffTenant
            proof = try? await planque.grantsReadProof(signedBy: { try signer.signConfirmed($0) })
        }
        guard gen == accountGeneration else { return }
        do {
            let r = try await cloud.answerCard(s.id, component: component.id, answer: value, session: session, rowsDigest: rowsDigest,
                                               proof: proof)
            guard gen == accountGeneration else { return }
            settleSetupChat(r.session)
            await followAnswered(s.id, run: r.run, gen: gen)
        } catch let e as TafsCloud.CloudError where e.status == 409 {
            guard gen == accountGeneration else { return }
            answered.remove(ref)
            // Refused for a reason tafs cloud words: KIFF's rows changed or there are none, the taf changed since its Start
            // card, or there's no plan. Its own words say so, over the card read again, for every refusal it words.
            if let words = TafsCloud.Handling.shown(e.words) { cardNotes[component.id] = words }
            await loadSetupThread()
        } catch let e as TafsCloud.CloudError where e.code == TafsCloud.aiConsentRequired {
            // Refused for want of the AI-data consent: its screen says why, and the card stays as
            // it was, its answers as chosen, to send again once it's allowed.
            guard gen == accountGeneration else { return }
            answered.remove(ref)
        } catch {
            guard gen == accountGeneration else { return }
            answered.remove(ref)
            // tafs cloud's own words when it refused with some (a Start on a device that only views); ours only when the
            // answer never reached it.
            cardNotes[component.id] = TafsCloud.Handling.shown((error as? TafsCloud.CloudError)?.words) ?? Words.Coach.answerDidNotReachSetup
        }
    }

    /// A card's answer as tafs cloud takes it, from the card's own form of it: a questions card's
    /// answers as they were chosen; an approval "approved" (whatever followed it, "approved,
    /// signed in"), "declined" or "failed: why"; a sign-in "signed in", "not now" or "failed:
    /// why"; a confirm the option's value. None for an answer the card doesn't take.
    nonisolated static func answerValue(_ type: SetupComponent.Kind, _ text: String) -> TafsCloud.CardAnswerValue? {
        let failed = text.hasPrefix("failed:") ? text : nil
        switch type {
        case .confirm:
            return text.isEmpty ? nil : .text(text)
        case .questions:
            guard let q = try? JSONDecoder().decode([String: TafsCloud.CardAnswerValue.QuestionAnswer].self, from: Data(text.utf8)) else { return nil }
            return .questions(q)
        case .approval:
            if text == "approved" || text.hasPrefix("approved,") { return .text("approved") }
            if text == "declined" { return .text("declined") }
            // Signed earlier, not by this tap (kiff/agents takes it as Already approved).
            if text.hasPrefix("already approved:") { return .text(text) }
            return failed.map { .text($0) }
        case .signIn:
            if text == "signed in" || text == "not now" { return .text(text) }
            return failed.map { .text($0) }
        case .drive:
            // Only declining: a drive is approved by its signed start (docs/drive.md).
            return text == "declined" ? .text("declined") : nil
        case .appEvent:
            // "approved" only after the dial's own approval went through (`AppEventCard`); "declined" for Not now.
            return text == "approved" || text == "declined" ? .text(text) : nil
        default:
            return nil
        }
    }

    /// Follows the run a card's answer let go on, as a message's stream is followed: its words
    /// as it writes them, then the thread. A stream that can't open leaves it to the thread.
    private func followAnswered(_ setupID: String, run: String, gen: Int) async {
        let conversation = setupConversationGeneration
        setupAwaiting = clock()
        guard let events = try? await cloud.resumeRun(setupID, run: run) else {
            await loadSetupThread()
            return
        }
        guard gen == accountGeneration, conversation == setupConversationGeneration else { return }
        setupLiveBefore = Set(setupThread.items.map(\.id))
        setupLive = LiveAnswer(started: clock())
        setupStream = Task { await self.followSetupStream(events, text: "", gen: gen, conversation: conversation) }
    }

    /// Approve on a Coach card (kiff/tafs#413): tafs cloud decides. The phone sends that Approve was
    /// tapped, with what the card showed; tafs cloud reads planque's grant (as this phone) and
    /// KIFF's draft and says what needs signing, if anything. With nothing to sign it answers Coach
    /// itself (already approved, or failed with why), and the card shows its note. Otherwise the
    /// phone signs exactly the message it's given, under Face ID, makes the one call it names as
    /// given (planque's approve and the vendor's sign-in, or KIFF's draft confirm), and reports
    /// what came of it, signed as a setup call. tafs cloud checks the report with KIFF and the
    /// service before Coach hears "approved". The phone never builds an approval's answer.
    func approve(_ component: SetupComponent, shown: String?, shownDraft: String?) async {
        let gen = accountGeneration
        await approveAsked(component, shown: shown, shownDraft: shownDraft)
        // KIFF's words for the next tap, read again after each approval (as Android's `readWindowWords`).
        if gen == accountGeneration { await readWindowWords() }
    }

    private func approveAsked(_ component: SetupComponent, shown: String?, shownDraft: String?) async {
        // A view-only session approves nothing: say why on the card, before any Face ID or Touch ID.
        if mode == .kiff && approvalViewOnly { cardNotes[component.id] = approvalKeyLostWords; return }
        // A pick whose KIFF lines haven't come yet: nothing is signed, since KIFF would refuse a confirm without them. The
        // Face ID isn't spent on it; the card says it's still reading (as Android's `KindsToConfirm.Refused`).
        if let id = component.draft, let version = shownDraft, kindsWaiting(id, version: version) {
            cardNotes[component.id] = Words.Connect.readingRequest
            return
        }
        // A pick the draft read now no longer serves: nothing is asked or signed (neither the picks left nor the plain draft,
        // as neither was the preview shown). The picks and their preview go, and the card says it changed, as Android's and the
        // Mac's.
        if let id = component.draft, let version = shownDraft, dropsUnservedPicks(id, version: version, drawn: setupDrafts[id]) {
            cardNotes[component.id] = Words.Version.outOfDateCard
            return
        }
        if let reask = self.reask(for: component), let grant = component.grant, kindsWaiting(KIFFClient.reaskPrefix + grant, version: reask.digest) {
            cardNotes[component.id] = Words.Connect.readingRequest
            return
        }
        // A taf with no app (docs/api.md): its card names KIFF's draft and no grant, and its Approve signs that draft alone,
        // only on tafs cloud's mark and words (`noAppWords`) and at the version they were read at. A card that merely lacks a
        // grant is never approved on that alone. As Android's `approveCoach`.
        let noApp = component.isNoApp
        // tafs cloud's words and this phone's own read of KIFF's draft must agree: no Card, unsigned, at the words' version.
        let noAppWords = component.noAppApprovable(draft: component.draft.flatMap { setupDrafts[$0] })
        if noApp && noAppWords == nil { cardNotes[component.id] = Words.Version.outOfDateCard; return }
        let shownDraft = noAppWords?.draftVersion ?? shownDraft
        guard let grantID = noApp ? component.draft.map({ "draft:\($0)" }) : component.grant, let s = setupTaf else { return }
        lastError = nil
        shownTermsChanged = false
        cardNotes[component.id] = nil
        guard planqueReady, sessionHasKey, let tenant = kiffTenant else {
            cardNotes[component.id] = Words.Connect.startConnectedToolsFirst(device: "\(ThisDevice.kind)")
            return
        }
        guard connecting == nil else {
            cardNotes[component.id] = Words.Connect.anotherApproval
            return
        }
        connecting = grantID
        defer { connecting = nil; connectStep = nil }
        let gen = accountGeneration
        let signer = self.signer
        planque.tenant = tenant
        planque.signer = { try signer.signConfirmed($0) }
        kiff.tenant = tenant
        defer { planque.signer = nil; kiff.setupSigner = nil; planque.window = nil; kiff.signsInWindow = false; kiff.windowReconfirm = nil }
        let ref = cardRef(component.id)
        let session = setupThread.components.last { $0.ref == ref }?.session
        do {
            // The read proof: planque shows the grant to tafs cloud only as this phone; it signs and grants nothing there.
            let proof = try? await planque.grantsReadProof(signedBy: { try signer.signConfirmed($0) })
            let words = noApp ? nil : grants.first { $0.id == grantID }.flatMap { shownWords(for: $0) }
            // With the taf's Card drafted and drawn on the card (its lines, at the version shown), the phone can sign
            // the tools added to a connected app and that Card together; tafs cloud asks for it only when that's on,
            // and otherwise answers as before. A Card the card didn't draw is never signed with the tools.
            let drawn = component.draft.flatMap { setupDrafts[$0] }
            let can: [String]? = !noApp && Self.cardDrawn(drawn, shownDraft: shownDraft) ? [RequestsTogether.toolsAndCards, RequestsTogether.signs] : nil
            // A taf with no app sends no grant key at all (never null or empty): tafs cloud reads its draft alone.
            let decision = try await cloud.approval(s.id, component: component.id, body: .init(
                grant: noApp ? nil : grantID, shownDigest: noApp ? nil : shown, draft: component.draft, shownDraft: shownDraft,
                words: words.map { .init(profileSHA256: $0.profileSHA256, wordsSHA256: $0.wordsSHA256) }, session: session,
                can: can), proof: proof)
            guard gen == accountGeneration else { return }
            switch decision.outcome {
            case "answered":
                cardNotes[component.id] = decision.note
                await setupAnswered(s.id, ref: ref, decision: decision, gen: gen)
            case "read_again":
                cardNotes[component.id] = decision.note ?? Words.Version.outOfDateCard
                await refreshConnections()
                if let id = component.draft, let draft = try? await kiff.draft(id: id), gen == accountGeneration { setupDrafts[id] = draft }
            case "sign":
                guard let ask = decision.ask else { return }
                // A taf with no app signs its draft and nothing else: no connection, no tools.
                if noApp && ask.step != "cards" {
                    cardNotes[component.id] = Self.askNotThisCards
                    return
                }
                // What the card said this fingerprint signs (tafs cloud's mark, read with the thread) must be what
                // it signs now: the Card drawn as signed and only the connection asked, or the Card drawn as next
                // and asked now, is out of date. Nothing is signed, and the card is read again.
                guard Self.stepMatchesMark(component.signs, step: ask.step) else {
                    cardNotes[component.id] = Words.Version.outOfDateCard
                    await refreshConnections()
                    await loadSetupThread()
                    return
                }
                // A step this phone didn't say it can sign on this tap (`can`) is never signed, whatever tafs cloud asks.
                guard Self.stepWasOffered(ask.step, can: can) else {
                    cardNotes[component.id] = Self.askNotThisCards
                    return
                }
                let came: Came
                if ask.step == RequestsTogether.toolsAndCards {
                    // The tools added to a connected app and the Card over them, under one Face ID.
                    guard let together = try await approveToolsAndCard(ask, component: component, tenant: tenant,
                                                                       shown: shown, shownDraft: shownDraft, words: words, gen: gen) else { return }
                    came = together
                } else {
                    // The phone is the last check, not a signing service: it signs only the message this card
                    // implies, rebuilt from what it holds (its own account, the card's grant or draft, the ask's
                    // digest or version), and refuses any other.
                    // KIFF's words for the connection's profile, as the card showed them: the approve body carries their digests, or none.
                    let shownProfile = words.map { PlanqueClient.ApproveBody.KIFFProfile(profileSHA256: $0.profileSHA256, wordsSHA256: $0.wordsSHA256) }
                    guard ask.message == Self.expectedApprovalMessage(ask, component: component, tenant: tenant, shownDigest: shown, shownDraft: shownDraft,
                                                                      shownProfile: shownProfile) else {
                        cardNotes[component.id] = Self.askNotThisCards
                        return
                    }
                    // tafs cloud's hint that the call takes an approval window (kiff/tafs#494): one Face ID opens it,
                    // unless this phone holds one, and the call goes as a tap. The service decides; a KIFF without
                    // windows leaves the step as it was. As Android's `holdWindow`. Only on a card that says Approve is
                    // a tap (`signs.takes`): a card whose line says Face ID is asked always asks it, so Approve never
                    // approves without the Face ID the card promised (the owner's emulator pass, 21 Nov).
                    // A grant for the owner's own Chrome always takes Face ID: its sites are signed under it.
                    let ownChrome = grants.first { $0.id == ask.planque?.grant }?.request.browser?.driver == "extension"
                    // A re-ask takes Face ID and the approval key, never a tap: a window doesn't count for it, picks or none.
                    let isReask = reask(for: component) != nil
                    let takesWindow = !isReask && Self.approveIsTap(askKey: ask.key, signs: component.signs, windowAvailable: windowAvailable, ownChrome: ownChrome)
                    // The window is the taf's whose step opened it: another taf's is closed, and this step's Face ID
                    // opens this taf's own.
                    if takesWindow, kiff.window != nil, windowTaf != s.id { await closeWindow() }
                    // KIFF holds the window to the agent the step is for (kiff/cloud#189): a Cards step's draft's
                    // agent, or a planque step's grant request's agent; with neither, none, and no Card goes in it.
                    // As Android. Not the Coach's own agent, which would keep the new taf's Cards out of the window.
                    let windowAgent = component.draft.flatMap { setupDrafts[$0]?.agentID }
                        ?? grants.first { $0.id == ask.planque?.grant }?.request.agent
                    guard gen == accountGeneration else { return }
                    let confirm: @MainActor () async throws -> Void = { _ = try await signer.sign(Data(ask.message.utf8), reason: ask.reason, grants: true) }
                    var windowed = takesWindow && kiff.window != nil
                    do {
                        // Held already: no Face ID, a tap. Otherwise Face ID, over exactly this message, as before.
                        if !windowed { try await confirm() }
                    } catch {
                        cardNotes[component.id] = ApprovalReadiness.notApproved(error, kind: Biometry.kind)
                        Haptics.warning()
                        return
                    }
                    guard gen == accountGeneration else { return }
                    kiff.setupSigner = { try signer.signConfirmed($0) }
                    // The approval key opens the window under that one Face ID.
                    if takesWindow && !windowed { windowed = try await openWindow(for: s.id, agent: windowAgent) }
                    guard gen == accountGeneration else { return }
                    useWindow(windowed, reconfirm: confirm)
                    // No window opened: planque's calls go with the approval key under this Face ID, never the device key alone.
                    let before = planque.signer
                    if !windowed && sessionHasApprovalKey { planque.signer = { try signer.signApprovalConfirmed($0) } }
                    var made = await makeAskedCall(ask, tenant: tenant, gen: gen)
                    planque.signer = before
                    // planque says the window ended before anything was done: a new one, behind Face ID, and the call once more.
                    if windowed && made.windowEnded {
                        kiff.window = nil
                        useWindow(false, reconfirm: confirm)
                        do {
                            try await confirm()
                        } catch {
                            cardNotes[component.id] = ApprovalReadiness.notApproved(error, kind: Biometry.kind)
                            Haptics.warning()
                            return
                        }
                        guard gen == accountGeneration else { return }
                        var reopened = false
                        if windowAvailable { reopened = try await openWindow(for: s.id, agent: windowAgent) }
                        guard gen == accountGeneration else { return }
                        useWindow(reopened, reconfirm: confirm)
                        // No new window: the approval key under this Face ID, as on the first try; never the device key alone.
                        let before = planque.signer
                        if !reopened && sessionHasApprovalKey { planque.signer = { try signer.signApprovalConfirmed($0) } }
                        made = await makeAskedCall(ask, tenant: tenant, gen: gen)
                        planque.signer = before
                    }
                    useWindow(false, reconfirm: confirm)
                    came = made
                }
                guard gen == accountGeneration else { return }
                await refreshConnections()
                guard gen == accountGeneration else { return }
                // A fresh read proof for the report: the first was spent by the approval's read, and planque takes each
                // signed request once, within minutes (a vendor sign-in can take longer).
                let reportProof = try? await planque.grantsReadProof(signedBy: { try signer.signConfirmed($0) })
                let outcome = try await cloud.approvalReport(s.id, component: component.id, ask: ask.id,
                                                             body: .init(result: came.result, status: came.status, why: came.why, session: session),
                                                             proof: reportProof, tenant: tenant, signedBy: { try signer.signConfirmed($0) })
                guard gen == accountGeneration else { return }
                cardNotes[component.id] = outcome.note
                await setupAnswered(s.id, ref: ref, decision: outcome, gen: gen)
            default:
                cardNotes[component.id] = Words.Coach.unknownAnswer
            }
        } catch let refused as TafsCloud.CloudError where refused.code == Self.signInNotConfirmed {
            // tafs cloud's own line: the sign-in went through and isn't confirmed yet, so Approve
            // again confirms it. Said as it is, never as an answer that didn't arrive.
            guard gen == accountGeneration else { return }
            cardNotes[component.id] = refused.words ?? refused.message
            await loadSetupThread()
            // Once the thread is read again: a card it shows as failed is the same failure, one buzz.
            Haptics.warning()
        } catch {
            guard gen == accountGeneration else { return }
            cardNotes[component.id] = Words.Coach.answerNotReached(why: "\(error.localizedDescription)")
            await loadSetupThread()
            Haptics.warning()
        }
    }

    /// tafs cloud's code when a sign-in planque holds isn't confirmed yet: the card asks again.
    nonisolated static let signInNotConfirmed = "sign_in_not_confirmed"

    /// How giving a key and its Card under one Face ID went (`approveKeyAndCard`).
    enum KeyAndCard: Equatable {
        /// The key went in and the Card is confirmed, under one signature.
        case done
        /// tafs cloud didn't ask for the one signature (it isn't on there, or this card has no
        /// Card drafted): nothing was signed, and the key is given by itself, as before.
        case notOffered
        /// It was asked and didn't finish. The card's note says why.
        case failed
    }

    /// A key and its taf's Card under one Face ID (docs/secure-connection.md), from the key's
    /// sheet opened on Coach's card. The phone tells tafs cloud it can sign the step; when tafs
    /// cloud asks for it, the phone checks the ask names this card's grant, the digest it showed,
    /// this card's draft and the version it showed, builds both requests itself with one
    /// `signed_at`, signs their two hashes once with the approval key, and sends the key to the
    /// connection server, then the confirm to KIFF. It reports what came of them, and tafs cloud
    /// checks both before Coach hears "approved". The key never goes to tafs cloud.
    func approveKeyAndCard(_ component: SetupComponent, shown: String?, shownDraft: String?, key: String) async -> KeyAndCard {
        guard let grantID = component.grant, let draftID = component.draft, let shown, let shownDraft, let s = setupTaf,
              planqueReady, sessionHasKey, let tenant = kiffTenant, connecting == nil else { return .notOffered }
        if approvalViewOnly { cardNotes[component.id] = approvalKeyLostWords; return .failed }
        // The Card's picks go in the confirm this Face ID signs with the key, so they're held to what `approveAsked` holds:
        // none waiting for KIFF's lines, and every one still served by the draft read now. Else nothing is asked or signed.
        if kindsWaiting(draftID, version: shownDraft) {
            cardNotes[component.id] = Words.Connect.readingRequest
            return .failed
        }
        if dropsUnservedPicks(draftID, version: shownDraft, drawn: setupDrafts[draftID]) {
            cardNotes[component.id] = Words.Version.outOfDateCard
            return .failed
        }
        cardNotes[component.id] = nil
        lastError = nil
        connecting = grantID
        defer { connecting = nil; connectStep = nil }
        let gen = accountGeneration
        let signer = self.signer
        planque.tenant = tenant
        planque.signer = { try signer.signConfirmed($0) }
        kiff.tenant = tenant
        defer { planque.signer = nil; kiff.setupSigner = nil }
        let ref = cardRef(component.id)
        let session = setupThread.components.last { $0.ref == ref }?.session
        do {
            let proof = try? await planque.grantsReadProof(signedBy: { try signer.signConfirmed($0) })
            let grant = grants.first { $0.id == grantID }
            let words = grant.flatMap { shownWords(for: $0) }
            let decision = try await cloud.approval(s.id, component: component.id, body: .init(
                grant: grantID, shownDigest: shown, draft: draftID, shownDraft: shownDraft,
                words: words.map { .init(profileSHA256: $0.profileSHA256, wordsSHA256: $0.wordsSHA256) }, session: session,
                can: [RequestsTogether.keyAndCards]), proof: proof)
            guard gen == accountGeneration else { return .failed }
            switch decision.outcome {
            case "answered":
                cardNotes[component.id] = decision.note
                await setupAnswered(s.id, ref: ref, decision: decision, gen: gen)
                return .failed
            case "read_again":
                cardNotes[component.id] = decision.note ?? Words.Version.outOfDateCard
                await refreshConnections()
                if let draft = try? await kiff.draft(id: draftID), gen == accountGeneration { setupDrafts[draftID] = draft }
                return .failed
            case "sign":
                break
            default:
                cardNotes[component.id] = Words.Coach.unknownAnswer
                return .failed
            }
            // Another step (the two signatures, as before): nothing is signed here, and the key goes by itself.
            guard let ask = decision.ask, ask.step == RequestsTogether.keyAndCards else { return .notOffered }
            // The phone is the last check: the ask must be this card's, for what the person was shown.
            guard let grant, grant.digestMatches, grant.digest == shown,
                  Self.keyAndCardIsThisCards(ask, grant: grantID, shownDigest: shown, draft: draftID, shownDraft: shownDraft),
                  grant.profile == nil || words != nil else {
                // An ask for another grant or draft isn't this card's. One for this card at a digest or a
                // version the phone didn't read is out of date: the card is read again, and nothing is signed.
                let sameCard = ask.planque?.grant == grantID && ask.kiff?.draft == draftID
                cardNotes[component.id] = sameCard ? Words.Version.outOfDateCard : Self.askNotThisCards
                if sameCard {
                    await refreshConnections()
                    if let draft = try? await kiff.draft(id: draftID), gen == accountGeneration { setupDrafts[draftID] = draft }
                }
                return .failed
            }
            let signedAt = SigningTime.next()
            let keyRequest = try planque.prepareKey(grant, key: key, words: words, signedAt: signedAt)
            let kinds = kindsToSign(draftID, version: shownDraft)
            let confirm = try kiff.prepareConfirmDraft(id: draftID, version: shownDraft, signedAt: signedAt, kinds: kinds)
            let keyHash = RequestsTogether.hash(keyRequest.message), confirmHash = RequestsTogether.hash(confirm.message)
            let signature: String
            do {
                signature = try await signer.signApproval(RequestsTogether.message(tenant: tenant, signedAt: signedAt, keyHash, confirmHash), reason: ask.reason)
            } catch {
                cardNotes[component.id] = ApprovalReadiness.notApproved(error, kind: Biometry.kind)
                return .failed
            }
            guard gen == accountGeneration else { return .failed }
            // The key first, then the Card: a Card is never confirmed for a key that didn't go in.
            let came: Came
            do {
                let given = try await planque.giveKey(keyRequest, signature: signature, with: confirmHash)
                if given.connected {
                    do {
                        _ = try await kiff.confirmDraft(confirm, signatureHeader: RequestsTogether.header(signedAt: signedAt, signature: signature, with: keyHash))
                        await keepKIFFAlerts(tenant: tenant, gen: gen)
                        came = Came(result: "confirmed")
                    } catch {
                        came = Came(result: "failed", why: error.localizedDescription)
                        if kinds != nil { await readKindsAgain(draftID, version: shownDraft) }
                    }
                } else {
                    came = Came(result: "not_connected", status: given.status)
                }
            } catch {
                came = Came(result: "failed", why: Words.Connect.keyNotGiven(why: "\(error.localizedDescription)"))
            }
            guard gen == accountGeneration else { return .failed }
            await refreshConnections()
            guard gen == accountGeneration else { return .failed }
            let reportProof = try? await planque.grantsReadProof(signedBy: { try signer.signConfirmed($0) })
            let outcome = try await cloud.approvalReport(s.id, component: component.id, ask: ask.id,
                                                         body: .init(result: came.result, status: came.status, why: came.why, session: session),
                                                         proof: reportProof, tenant: tenant, signedBy: { try signer.signConfirmed($0) })
            guard gen == accountGeneration else { return .failed }
            cardNotes[component.id] = outcome.note
            await setupAnswered(s.id, ref: ref, decision: outcome, gen: gen)
            return came.result == "confirmed" ? .done : .failed
        } catch {
            guard gen == accountGeneration else { return .failed }
            cardNotes[component.id] = Words.Coach.answerNotReached(why: "\(error.localizedDescription)")
            await loadSetupThread()
            return .failed
        }
    }

    /// Whether a `key_and_cards` ask is this card's, for what the person was shown: its grant
    /// and the digest shown, its draft and the version shown. Anything else is refused, and
    /// nothing is signed.
    nonisolated static func keyAndCardIsThisCards(_ ask: TafsCloud.ApprovalDecision.Ask, grant: String, shownDigest: String, draft: String, shownDraft: String) -> Bool {
        guard ask.step == RequestsTogether.keyAndCards, let p = ask.planque, let k = ask.kiff else { return false }
        return p.grant == grant && p.body.digest == shownDigest && k.draft == draft && k.version == shownDraft
    }

    /// The steps signed only where this phone said it can (`can`); `connect` and `cards` are always.
    nonisolated static let stepsAskedOnlyIfOffered: Set<String> = [RequestsTogether.toolsAndCards, RequestsTogether.keyAndCards]

    /// Whether this tap may sign `step`: one of the steps only offered (`stepsAskedOnlyIfOffered`) must be in the `can` it sent.
    nonisolated static func stepWasOffered(_ step: String, can: [String]?) -> Bool {
        !stepsAskedOnlyIfOffered.contains(step) || (can ?? []).contains(step)
    }

    /// Tools added to a connected app and the taf's Card over them, under one Face ID
    /// (`tools_and_cards`, docs/secure-connection.md). The phone checks the ask is this card's, for
    /// what the person was shown, builds planque's approve and KIFF's confirm itself with one
    /// `signed_at`, and signs their two hashes once with the approval key. It sends the approve
    /// first, and the confirm only once planque says the app is connected with the tools: a Card
    /// is never confirmed over tools that aren't in. Nil when nothing was sent: the card's note says why.
    private func approveToolsAndCard(_ ask: TafsCloud.ApprovalDecision.Ask, component: SetupComponent, tenant: String,
                                     shown: String?, shownDraft: String?, words: ProfileWords?, gen: Int) async throws -> Came? {
        let grant = component.grant.flatMap { id in grants.first { $0.id == id } }
        guard let grant, let shown, let shownDraft, let draftID = component.draft,
              let body = try? PlanqueClient.approveBody(grant, words: words),
              Self.toolsAndCardIsThisCards(ask, grant: grant.id, body: body, shownDigest: shown, draft: draftID, shownDraft: shownDraft) else {
            // An ask for another grant or draft isn't this card's. One for this card at a digest or a
            // version the phone didn't read is out of date: the card is read again, and nothing is signed.
            let sameCard = ask.planque?.grant == component.grant && ask.kiff?.draft == component.draft
            cardNotes[component.id] = sameCard ? Words.Version.outOfDateCard : Self.askNotThisCards
            if sameCard {
                await refreshConnections()
                if let id = component.draft, let draft = try? await kiff.draft(id: id), gen == accountGeneration { setupDrafts[id] = draft }
            }
            return nil
        }
        let signedAt = SigningTime.next()
        let approveRequest = try planque.prepareApprove(grantID: grant.id, body: body, signedAt: signedAt)
        let kinds = kindsToSign(draftID, version: shownDraft)
        let confirm = try kiff.prepareConfirmDraft(id: draftID, version: shownDraft, signedAt: signedAt, kinds: kinds)
        let approveHash = RequestsTogether.hash(approveRequest.message), confirmHash = RequestsTogether.hash(confirm.message)
        let signature: String
        do {
            signature = try await signer.signApproval(RequestsTogether.message(tenant: tenant, signedAt: signedAt, approveHash, confirmHash), reason: ask.reason)
        } catch {
            cardNotes[component.id] = ApprovalReadiness.notApproved(error, kind: Biometry.kind)
            return nil
        }
        guard gen == accountGeneration else { return nil }
        // The tools first, then the Card.
        let tools: Came
        do {
            let approved = try await planque.approve(approveRequest, signature: signature, with: confirmHash)
            // No window while the person is at the vendor's page: only the confirm after it opens one (in `connectedAfter`).
            tools = try await connectedAfter(approved, grantID: grant.id, tenant: tenant, gen: gen)
        } catch VendorSignIn.SignInError.cancelled {
            return Came(result: "sign_in_closed")
        } catch {
            return Came(result: "failed", why: error.localizedDescription)
        }
        guard tools.result == "connected", gen == accountGeneration else { return tools }
        do {
            _ = try await kiff.confirmDraft(confirm, signatureHeader: RequestsTogether.header(signedAt: signedAt, signature: signature, with: approveHash))
            await keepKIFFAlerts(tenant: tenant, gen: gen)
            return Came(result: "confirmed")
        } catch {
            if kinds != nil { await readKindsAgain(draftID, version: shownDraft) }
            return Came(result: "failed", why: error.localizedDescription)
        }
    }

    /// Whether Coach's card drew the Card it would sign: the draft was read, the card shows its
    /// lines (KIFF's lines by category when it serves them, else the Cards' own `lines`, limits and all: none means
    /// nothing drawn), and it's at the version shown.
    nonisolated static func cardDrawn(_ draft: KIFFClient.AgentDraft?, shownDraft: String?) -> Bool {
        guard let draft, let shownDraft, draft.noTools != true,
              !(draft.mayDo?.isEmpty ?? true) || !draft.lines.isEmpty else { return false }
        return draft.version == shownDraft
    }

    /// Whether the step tafs cloud asks signs the Card as the card's mark said: `card: true` for a step that
    /// signs it (`cards`, `key_and_cards`, `tools_and_cards`), `card: false` for one that doesn't. No mark: any.
    nonisolated static func stepMatchesMark(_ signs: SetupComponent.Signs?, step: String) -> Bool {
        guard let card = signs?.card else { return true }
        return card == ["cards", RequestsTogether.keyAndCards, RequestsTogether.toolsAndCards].contains(step)
    }

    /// What this phone says it can do beyond connect and cards: sign a key and its Card from the key's sheet,
    /// and an app's tools and its Card from Coach's card; and draw tafs cloud's mark of what a fingerprint
    /// signs (`signs`), so a held sign-in's first tools may go with their Card in one fingerprint.
    nonisolated static let stepsSignedHere = [RequestsTogether.toolsAndCards, RequestsTogether.keyAndCards, RequestsTogether.signs,
                                              RequestsTogether.noAppCards]

    /// Whether a `tools_and_cards` ask is this card's, for what the person was shown: its grant,
    /// planque's approve exactly as this phone builds it for the digest shown (and KIFF's words for
    /// its profile), its draft and the version shown. Anything else is refused, and nothing is signed.
    nonisolated static func toolsAndCardIsThisCards(_ ask: TafsCloud.ApprovalDecision.Ask, grant: String, body: PlanqueClient.ApproveBody,
                                                    shownDigest: String, draft: String, shownDraft: String) -> Bool {
        guard ask.step == RequestsTogether.toolsAndCards, let p = ask.planque, let k = ask.kiff else { return false }
        return p.grant == grant && p.body == body && body.digest == shownDigest && k.draft == draft && k.version == shownDraft
    }

    /// Approve on Coach's drive card (docs/drive.md): the start is signed with the approval key, behind
    /// Face ID or Touch ID, as a setup call (`kiff.request.v1` over this request). tafs cloud starts the
    /// drive only for that key, and tells Coach the drive is on. Then Coach's chat closes into its
    /// button, and the drive follows its stream until it ends.
    func approveDrive(_ component: SetupComponent) async {
        cardNotes[component.id] = nil
        guard mode == .kiff, let tenant = kiffTenant else {
            cardNotes[component.id] = Words.Error.signInFirstOnDevice(device: "\(ThisDevice.kind)")
            return
        }
        let ref = cardRef(component.id)
        guard let session = setupThread.components.last(where: { $0.ref == ref })?.session ?? setupChat else { return }
        let task = component.text ?? component.title ?? Words.Drive.driveApp
        let body = TafsCloud.driveStartBody(session: session, task: task, component: component.id)
        let signedAt = SigningTime.next()
        let message = KIFFClient.requestMessage(tenant: tenant, method: "POST", uri: TafsCloud.drivePath, body: body, signedAt: signedAt)
        let gen = accountGeneration
        // tafs cloud starts a drive only for the approval key, outside any window: the window this phone
        // holds is closed first, as on Android.
        if kiff.window != nil { await closeWindow() }
        guard gen == accountGeneration else { return }
        let signature: String
        do {
            signature = try await signer.signApproval(message, reason: Words.Drive.approval(task: "\(task)"))
        } catch {
            guard gen == accountGeneration else { return }
            cardNotes[component.id] = ApprovalReadiness.notApproved(error, kind: Biometry.kind)
            return
        }
        guard gen == accountGeneration else { return }
        do {
            let drive = try await cloud.startDrive(body: body, signature: "t=\(signedAt),v1=\(signature)")
            guard gen == accountGeneration else { return }
            answered.insert(ref)
            let driving = DriveSession.shared
            driving.onStart = { [weak self] in self?.coachOpen = false }
            driving.onEnd = { [weak self] in
                self?.coachOpen = true
                Task { [weak self] in await self?.loadSetupThread() }
            }
            driving.tafOnScreen = { [weak self] in
                guard let self, let id = self.tafOnScreen else { return nil }
                return self.taf(id)?.name
            }
            driving.begin(drive, cloud: cloud)
        } catch {
            guard gen == accountGeneration else { return }
            // tafs cloud's words: the approval key is needed, or the card isn't there any more.
            cardNotes[component.id] = (error as? TafsCloud.CloudError)?.errorDescription ?? Words.Coach.Drive.cant(why: "\(error.localizedDescription)")
        }
    }

    /// After a launch: a drive this phone left on when it closed is over (it never outlives the app).
    func endLeftoverDrive() async {
        guard mode == .kiff, signedIn else { return }
        await DriveSession.shared.endLeftover(cloud)
    }

    /// tafs cloud asked this phone to sign a message that isn't this card's: refused, nothing signed.
    static var askNotThisCards: String { Words.Coach.askNotThisCards }

    /// The message this card's approval may sign, rebuilt from what the phone holds: its own account, the
    /// card's grant and the digest the person was shown for the connect step; the card's draft and the
    /// version the person was shown for the Cards step. Nil for an ask that names another grant, draft,
    /// digest or version, or a step this app doesn't know, and when nothing was shown: the phone signs
    /// nothing it can't rebuild itself from what the person read. `shownProfile` is the digests of KIFF's
    /// words for the connection's profile as the card showed them; none shown, none.
    nonisolated static func expectedApprovalMessage(_ ask: TafsCloud.ApprovalDecision.Ask, component: SetupComponent, tenant: String,
                                                    shownDigest: String?, shownDraft: String?,
                                                    shownProfile: PlanqueClient.ApproveBody.KIFFProfile? = nil) -> String? {
        switch ask.step {
        case "connect":
            // The digest is what the person saw, never the ask's: terms they never read are never signed.
            guard let p = ask.planque, p.grant == component.grant, let grant = component.grant,
                  let shownDigest, p.body.digest == shownDigest else { return nil }
            // The whole approve body is the one the phone builds from what was shown: the digest, and KIFF's
            // profile words' digests when words were shown. tafs cloud's body is signed only when it's that, so
            // another profile, other words, words left out or a field added are never approved as the owner's.
            guard !p.extraFields, p.body == shownConnectBody(shownDigest, shownProfile) else { return nil }
            return "tafs.connect.v1|\(tenant)|\(grant)|\(shownDigest)"
        case "cards":
            guard let k = ask.kiff, let draft = component.draft, k.draft == draft, let shownDraft, k.version == shownDraft else { return nil }
            return "tafs.cards.v1|\(tenant)|\(draft)|\(shownDraft)"
        default:
            return nil
        }
    }

    /// planque's approve body for what the card showed: the digest, and `kiff_profile` only when KIFF's words
    /// were shown. As Android's `shownConnectBody`.
    nonisolated static func shownConnectBody(_ shownDigest: String, _ shownProfile: PlanqueClient.ApproveBody.KIFFProfile?) -> PlanqueClient.ApproveBody {
        PlanqueClient.ApproveBody(digest: shownDigest, kiffProfile: shownProfile)
    }

    /// What came of the call tafs cloud asked for, as the report says it: never an answer, only what happened.
    private struct Came {
        let result: String
        var status: String? = nil
        var why: String? = nil
        /// planque refused it: signed in an approval window that had ended, so nothing was done.
        var windowEnded = false
    }

    /// Makes the one call tafs cloud asked for, as given, and says what came of it.
    private func makeAskedCall(_ ask: TafsCloud.ApprovalDecision.Ask, tenant: String, gen: Int) async -> Came {
        do {
            if ask.step == "cards" {
                guard let k = ask.kiff else { return Came(result: "failed", why: Words.Coach.noDraftNamed) }
                let kinds = kindsToSign(k.draft, version: k.version)
                do {
                    _ = try await kiff.confirmDraft(id: k.draft, version: k.version, kinds: kinds)
                } catch {
                    if kinds != nil { await readKindsAgain(k.draft, version: k.version) }
                    throw error
                }
                await keepKIFFAlerts(tenant: tenant, gen: gen)
                return Came(result: "confirmed")
            }
            guard let p = ask.planque else { return Came(result: "failed", why: Words.Connect.tafsCloudNamedNoConnection) }
            var body = p.body
            // A grant that uses the owner's own Chrome is approved with this phone's signature over its sites, made with the
            // approval key under the Face ID of this approval, over the sites the digest the owner saw covers.
            if let grant = grants.first(where: { $0.id == p.grant }), grant.request.browser?.driver == "extension" {
                guard grant.digestMatches, grant.digest == p.body.digest else { throw PlanqueClient.PlanqueError.digestMismatch }
                let signer = self.signer
                if grant.asksFullScope {
                    // The whole web in the owner's Chrome: approved only with the full scope, v2 over the named sites.
                    body.chromeSitesSig = try ChromePairing.fullSignature(of: grant) { try signer.signApprovalConfirmed($0) }
                    body.chromeScope = "full"
                } else {
                    body.chromeSitesSig = try ChromePairing.sitesSignature(of: grant.request.browser, grant: grant.id) { try signer.signApprovalConfirmed($0) }
                }
            }
            // planque's re-ask of Setup's reads on a connection already signed in (tafs cloud's `connect` step over the re-ask's
            // digest): the approve carries the person's "It only reads", from KIFF's preview for exactly those picks, signed by
            // the approval key behind this Face ID, never a tap in a window. Nothing is signed for a re-ask whose Card wasn't
            // read at that digest, or a pick whose preview hasn't come.
            if let grant = grants.first(where: { $0.id == p.grant }), let reask = grant.reask, p.body.digest == reask.digest {
                let key = KIFFClient.reaskPrefix + grant.id
                guard reaskCards[grant.id]?.version == reask.digest, !kindsWaiting(key, version: reask.digest) else {
                    return Came(result: "failed", why: Words.Version.outOfDateCard)
                }
                // Only the approval key signs a re-ask: with none in this session nothing is sent, the card says why, and planque
                // keeps the request for a phone that can.
                // A phone with no Face ID or fingerprint enrolled is told to add one, since signing in again changes nothing.
                guard sessionHasApprovalKey else {
                    return Came(result: "failed", why: noApprovalKeyHere ? Words.Approval.addFaceIdFirst(device: "\(ThisDevice.kind)") : approvalKeyLostWords)
                }
                let signer = self.signer
                let approvalKey: @MainActor (Data) throws -> String = { try signer.signApprovalConfirmed($0) }
                let kinds = kindsToSign(key, version: reask.digest)
                do {
                    let approved = try await planque.approveReask(grantID: grant.id, digest: reask.digest, kinds: kinds, approvalKey: approvalKey)
                    return try await connectedAfter(approved, grantID: grant.id, tenant: tenant, gen: gen)
                } catch {
                    // KIFF's lines may have moved: read again, so the next try signs the new ones.
                    if kinds != nil { await readKindsAgain(key, version: reask.digest) }
                    throw error
                }
            }
            let approved = try await planque.approve(grantID: p.grant, body: body)
            return try await connectedAfter(approved, grantID: p.grant, tenant: tenant, gen: gen)
        } catch VendorSignIn.SignInError.cancelled {
            return Came(result: "sign_in_closed")
        } catch PlanqueClient.PlanqueError.windowRequired {
            return Came(result: "failed", windowEnded: true)
        } catch {
            return Came(result: "failed", why: error.localizedDescription)
        }
    }

    // MARK: The approval window

    /// KIFF's words for the next approval while this phone holds an approval window ("No fingerprint
    /// for the next 4 minutes"), as KIFF sends them; none without a window. A card draws them only
    /// where tafs cloud marks its Approve a tap (`SetupComponent.windowWords`).
    @Published private(set) var windowWords: String?

    /// The taf whose approval step opened the window this phone holds: the window is that taf's alone. Another
    /// taf's step closes it and takes Face ID, which opens that taf's own. Nil for a window a connection opened
    /// outside Coach's chat, which no card uses.
    @Published private(set) var windowTaf: String?

    /// KIFF's window words for a card of [taf]: only while the window this phone holds is that taf's, so a card
    /// says Approve is a tap only where it is one.
    func windowWords(forTaf taf: String?) -> String? {
        guard let taf, windowTaf == taf else { return nil }
        return windowWords
    }

    /// How long an approval window is asked for: KIFF takes five minutes at most, and restarts it with
    /// each approval in it.
    nonisolated static let windowSeconds: TimeInterval = 300

    /// Whether Approve on a card goes as a tap inside an approval window, with no Face ID: only when tafs cloud's card says
    /// so (`signs.takes == "tap"`), its step hints the window, this phone may hold one, and the grant isn't the owner's own
    /// Chrome. Anything else, `takes` absent included, asks Face ID (contracts/flows/approval.json, `rule`).
    nonisolated static func approveIsTap(askKey: String?, signs: SetupComponent.Signs?, windowAvailable: Bool, ownChrome: Bool) -> Bool {
        !ownChrome && askKey == "window" && signs?.tap == true && windowAvailable
    }

    /// Whether an approval may take a window at all: not while Coach drives the app (every confirming
    /// signature asks for Face ID then, docs/drive.md), and only with the approval key KIFF holds for
    /// this session. Otherwise the step signs as it did.
    private var windowAvailable: Bool { !DriveRule.on && sessionHasApprovalKey && kiff.approvalSigner != nil }

    /// Opens an approval window at KIFF for five minutes, signed by the approval key under the Face ID
    /// this step just took, and shows KIFF's words for it. False for a KIFF without windows (404, 405):
    /// the step then goes on as before.
    private func openWindow(for taf: String? = nil, agent: String? = nil) async throws -> Bool {
        let expires = ISO8601DateFormatter().string(from: clock().addingTimeInterval(Self.windowSeconds))
        let nonce = (0..<16).map { _ in String(format: "%02x", UInt8.random(in: 0...255)) }.joined()
        do {
            let opened = try await kiff.openWindow(expires: expires, nonce: nonce, agent: agent)
            windowWords = opened.words
            windowTaf = taf
            return true
        } catch KIFFClient.KIFFError.server(let status, _, _) where status == 404 || status == 405 {
            return false
        }
    }

    /// Puts the step's calls in the window this phone holds, or takes them out: planque's and KIFF's
    /// are then signed by the device key with the window's id, and a refusal KIFF sends asks Face ID
    /// again (`reconfirm`) for the approval key.
    private func useWindow(_ on: Bool, reconfirm: @escaping @MainActor () async throws -> Void) {
        let id = on ? kiff.window?.id : nil
        planque.window = id
        kiff.signsInWindow = id != nil
        kiff.windowReconfirm = id != nil ? reconfirm : nil
    }

    /// KIFF's words for the next approval, while a window is held; none once it's gone. A window KIFF
    /// says isn't open is forgotten: the next approval asks for Face ID.
    func readWindowWords() async {
        guard kiff.window != nil else {
            windowWords = nil
            return
        }
        let gen = accountGeneration
        // Closed or dropped meanwhile: it stays gone.
        guard let read = try? await kiff.readWindow(), gen == accountGeneration, kiff.window != nil else { return }
        if read.window?.open != true { kiff.window = nil }
        windowWords = read.window?.open == true ? read.window?.words : nil
    }

    private var windowClosing: Task<Void, Never>?

    /// A language picked in the app (Account › Language): every screen draws its lines again in it, and
    /// tafs cloud's and KIFF's words are read again, since each request names the new language first.
    func languageChanged() {
        objectWillChange.send()
        // The sample's tafs are named in the language they were made in: named again in the new one.
        if mode == .sample {
            for i in tafs.indices {
                if let key = templateOf[tafs[i].id], let t = TafTemplates.template(key) { tafs[i].name = t.name }
            }
        }
        guard mode == .kiff else { return }
        Task { await refresh() }
    }

    /// Back on screen: a window still held has KIFF's words read again. Leaving the app (a vendor's sign-in page, the share
    /// sheet, a call) keeps it, as on Android: only the screen locking (`screenLocked`) and KIFF's own clock end the
    /// fingerprint session, so connecting an app asks for one Face ID, not two.
    func cameToForeground() {
        // A computer's request lives minutes, and its silent push isn't promised (low power, many at once): read again whenever
        // the app comes to the front, whichever screen is open, the brief too.
        Task { [weak self] in await self?.loadAsks() }
        // A card answered on another device while the app was away (or the Mac's window was behind) says so on return.
        if setupTaf != nil, !setupThread.components.isEmpty {
            Task { [weak self] in
                await self?.loadSetupThread()
                // A change's yes given on another device while away: its dial says so, and the card's buttons go.
                for taf in self?.knobCardsWaiting ?? [] { await self?.loadKnob(taf) }
            }
        }
        guard kiff.window != nil, windowClosing == nil else { return }
        Task { [weak self] in await self?.readWindowWords() }
    }

    /// When the last renewal of the window went, so a held window is renewed at most every 30 seconds of use.
    private var windowRenewed: Date?

    /// The person is using the app (a touch, `UseWatcher`): the window this phone holds slides to five minutes from now at
    /// KIFF, at most every 30 seconds, as Windows renews on input. So the fingerprint session ends only after five minutes
    /// of no use, a screen lock, or KIFF's own clock (the owner's ruling). A window KIFF says has ended is forgotten, and
    /// its words go.
    func usedApp() {
        guard mode == .kiff, kiff.window != nil, windowClosing == nil else { return }
        let now = clock()
        if let last = windowRenewed, now.timeIntervalSince(last) < 30 { return }
        windowRenewed = now
        let gen = accountGeneration
        let signer = self.signer
        Task { [weak self] in
            guard let self else { return }
            let words = await self.kiff.renewWindow(signedBy: { try signer.signConfirmed($0) })
            guard gen == self.accountGeneration else { return }
            if self.kiff.window == nil { self.windowWords = nil; self.windowTaf = nil }
            // KIFF's words for the window it slid ("for the next 5 minutes" from now), as Android draws them.
            else if let words, !words.isEmpty { self.windowWords = words }
        }
    }

    /// The screen locked: the window this phone holds is closed at once.
    func screenLocked() {
        windowClosing?.cancel()
        windowClosing = nil
        guard kiff.window != nil else { return }
        windowWords = nil
        windowTaf = nil
        windowClosing = Task { [weak self] in await self?.closeWindow() }
    }

    /// One of planque's routine routes (its `s.signed`: a door's subscription, a key, the picker, a Chrome's pairing or
    /// switch, Sign in again, Watch the run, the account's erase) outside a connect step. With `PLANQUE_WINDOW_REQUIRED`
    /// on, planque takes those only with the approval key, or with the device key inside an open approval window. Call it
    /// after the step's own Face ID (`signer.sign(_:reason:grants: true)`), or give `reason` and it takes that Face ID
    /// itself. The window held is used; else that Face ID opens one for this call, closed after it. A phone that can't
    /// hold one (a drive, no approval key here, a KIFF without windows) signs the call with its approval key under the
    /// same Face ID. Never the device key alone. A window that ended before planque read the call: one more Face ID, one
    /// new window, the call once more; KIFF opening none then stops, with nothing sent again.
    func routineInWindow<T>(_ reason: String? = nil, _ call: () async throws -> T) async throws -> T {
        let signer = self.signer
        // Neither a window nor the approval key to sign with: the call goes as before, and planque decides (`withApprovalKey`).
        guard windowAvailable || sessionHasApprovalKey else { return try await call() }
        if let reason { _ = try await signer.sign(Data("tafs.routine.v1|\(kiff.tenant ?? "")".utf8), reason: reason, grants: true) }
        // No window to hold: the approval key signs this one call, under the Face ID just taken.
        guard windowAvailable else { return try await withApprovalKey(call) }
        let held = kiff.window != nil
        if !held {
            // The caller's own signer comes back after (Delete account erases KIFF's side next with it).
            let setupBefore = kiff.setupSigner
            kiff.setupSigner = { try signer.signConfirmed($0) }
            defer { kiff.setupSigner = setupBefore }
            // A KIFF without windows: the approval key, as with no window.
            guard try await openWindow() else { return try await withApprovalKey(call) }
        }
        let reconfirm: @MainActor () async throws -> Void = { _ = try await signer.sign(Data("tafs.routine.v1|\(self.kiff.tenant ?? "")".utf8),
                                                                                         reason: reason ?? Words.Approval.approve, grants: true) }
        useWindow(true, reconfirm: reconfirm)
        defer {
            useWindow(false, reconfirm: {})
            if !held { Task { [weak self] in await self?.closeWindow() } }
        }
        do {
            return try await call()
        } catch PlanqueClient.PlanqueError.windowRequired {
            kiff.window = nil
            useWindow(false, reconfirm: {})
            try await reconfirm()
            // The caller's own signer comes back after (Delete account erases KIFF's side next with it).
            let setupBefore = kiff.setupSigner
            kiff.setupSigner = { try signer.signConfirmed($0) }
            defer { kiff.setupSigner = setupBefore }
            guard try await openWindow() else { throw PlanqueClient.PlanqueError.windowRequired }
            useWindow(true, reconfirm: reconfirm)
            return try await call()
        }
    }

    /// planque's routine calls with no window held (a drive, a KIFF without windows): signed by the approval key under the
    /// Face ID this step just took. A phone with no approval key can open no window either: its call goes as before, and
    /// planque decides. With `PLANQUE_WINDOW_REQUIRED` on it refuses (`window_required`), and the phone says the window
    /// ended; with it off, nothing changes for that phone.
    func withApprovalKey<T>(_ call: () async throws -> T) async throws -> T {
        guard sessionHasApprovalKey else { return try await call() }
        let signer = self.signer
        let before = planque.signer
        planque.signer = { try signer.signApprovalConfirmed($0) }
        defer { planque.signer = before }
        return try await call()
    }

    /// Closes the held window at KIFF, signed by the device key. Forgotten here whether or not KIFF
    /// heard: a window it still holds ends at its own time, and the next approval asks again.
    func closeWindow() async {
        let signer = self.signer
        try? await kiff.closeWindow(signedBy: { try signer.signConfirmed($0) })
        windowWords = nil
        windowTaf = nil
        windowClosing = nil
    }

    /// The window is the session's: a new sign-in opens its own, and KIFF ends it at sign-out.
    private func forgetWindow() {
        kiff.window = nil
        windowClosing?.cancel()
        windowClosing = nil
        windowWords = nil
        windowTaf = nil
        useWindow(false, reconfirm: {})
    }

    /// planque's answer to an approve, followed to where it ends: a sign-in it holds confirmed with
    /// its one-use code, or the vendor's sign-in made and confirmed. Connected only once planque says so.
    /// A grant's sign-in on the vendor's page. When the owner cancels it there, planque ends that sign-in too
    /// (`POST …/grants/{grant}/sign-in/cancel`, kiff/planque#604), so its link can't finish later and hold a token nobody
    /// confirmed. Only the owner's Cancel sends it: a sign-in that never came back sends nothing. If the call fails, the
    /// step closes as before and the link lapses by itself, so the failure isn't shown.
    private func signInAtVendor(_ url: URL, grantID: String) async throws -> URL {
        do {
            return try await vendorSignIn.signIn(at: url)
        } catch VendorSignIn.SignInError.cancelled {
            try? await planque.cancelSignIn(grantID: grantID)
            throw VendorSignIn.SignInError.cancelled
        }
    }

    /// Confirms a vendor sign-in with its one-use code. For an app that reaches only the files the owner picks, the sign-in
    /// came back through planque's picker page: the list is read first, and the files picked for this sign-in
    /// (`pickedForSignIn`) are signed with the code, exactly those, under a Face ID whose prompt names them. planque connects only with
    /// exactly the files picked. For any other app the list read finds none, and the confirm is as it always was.
    private func confirmSignIn(grantID: String, vendor: String?, code: String) async throws -> PlanqueClient.Grant {
        await refreshConnections()
        let held = grants.first(where: { $0.id == grantID })
        let files = held?.pickedForSignIn
        let before = connectStep
        defer { connectStep = before }
        if let files {
            // The approval's Face ID came before the pick, so it named no file: this one names exactly the files signed,
            // as a change's does. Cancelled, nothing is confirmed, and planque revokes the sign-in when its time is up.
            guard let tenant = kiffTenant else { throw PlanqueClient.PlanqueError.server(status: 401, message: Words.SignIn.againToSign) }
            let words = Words.Connect.Picked.sign(app: vendor ?? held?.vendor ?? "", files: PlanqueClient.Grant.shownTitles(files))
            connectStep = words
            _ = try await signer.sign(Data("tafs.picked.v1|\(tenant)|\(grantID)|\(files.map(\.id).joined(separator: ","))".utf8), reason: words, grants: true)
        }
        return try await planque.confirm(grantID: grantID, code: code, picked: files?.map(\.id))
    }

    /// The connection whose picked files are being changed, from its first Face ID until it's read again.
    @Published private(set) var changingPicked: String?
    /// Why a change of a connection's picked files didn't go through, by grant; cleared on the next try.
    @Published private(set) var pickedErrors: [String: String] = [:]

    /// Changes which files a connection that reaches only picked files can act on. One Face ID asks planque for its picker
    /// page; the owner picks there and closes it. A second Face ID, whose prompt names exactly the files picked, signs them,
    /// and they replace the connection's. Until then the old files stay. Closing the page without picking changes nothing.
    @discardableResult
    func changePicked(_ grant: PlanqueClient.Grant) async -> Bool {
        guard mode == .kiff, planqueReads, sessionHasKey, let tenant = kiffTenant, grant.picksFiles, grant.connected, changingPicked == nil else { return false }
        if approvalViewOnly { pickedErrors[grant.id] = approvalKeyLostWords; return false }
        pickedErrors[grant.id] = nil
        let gen = accountGeneration
        guard await setUpForWrite(tenant: tenant), gen == accountGeneration else {
            pickedErrors[grant.id] = lastError
            return false
        }
        let ask = Words.Connect.Picked.change
        do {
            _ = try await signer.sign(Data("tafs.picking.v1|\(tenant)|\(grant.id)".utf8), reason: ask, grants: true)
        } catch { return false }
        guard gen == accountGeneration else { return false }
        let signer = self.signer
        planque.tenant = tenant
        changingPicked = grant.id
        defer { changingPicked = nil }
        let link: URL
        planque.signer = { try signer.signConfirmed($0) }
        do {
            link = try await routineInWindow { try await planque.askPicking(grantID: grant.id) }
        } catch {
            planque.signer = nil
            pickedErrors[grant.id] = Words.Common.didntGoThrough(what: "\(ask)", why: "\(error.localizedDescription)")
            return false
        }
        planque.signer = nil
        // The page says to come back once the files are picked: closing it is how the owner does.
        do {
            _ = try await vendorSignIn.signIn(at: link)
        } catch VendorSignIn.SignInError.cancelled {
        } catch {
            pickedErrors[grant.id] = Words.Common.didntGoThrough(what: "\(ask)", why: "\(error.localizedDescription)")
            return false
        }
        guard gen == accountGeneration else { return false }
        await refreshConnections()
        guard gen == accountGeneration else { return false }
        guard let files = grants.first(where: { $0.id == grant.id })?.pickedForChange else {
            pickedErrors[grant.id] = Words.Connect.Picked.nothingPicked
            return false
        }
        let ids = files.map(\.id)
        let reason = Words.Connect.Picked.sign(app: grant.vendor, files: PlanqueClient.Grant.shownTitles(files))
        do {
            _ = try await signer.sign(Data("tafs.picked.v1|\(tenant)|\(grant.id)|\(ids.joined(separator: ","))".utf8), reason: reason, grants: true)
        } catch { return false }
        guard gen == accountGeneration else { return false }
        planque.signer = { try signer.signConfirmed($0) }
        defer { planque.signer = nil }
        do {
            _ = try await routineInWindow { try await planque.setPicked(grantID: grant.id, picked: ids) }
        } catch {
            pickedErrors[grant.id] = Words.Common.didntGoThrough(what: "\(reason)", why: "\(error.localizedDescription)")
            await refreshConnections()
            return false
        }
        await refreshConnections()
        return true
    }

    private func connectedAfter(_ approved: PlanqueClient.Approved, grantID: String, tenant: String, gen: Int) async throws -> Came {
        guard let signInURL = approved.signInURL else {
            // A fresh sign-in planque holds for this phone to confirm, with its one-use code:
            // confirmed here, then reported as planque answers it (unconfirmed, it's revoked).
            if approved.status == "signed_in", let code = approved.confirmCode {
                let confirmed = try await routineInWindow { try await self.confirmSignIn(grantID: grantID, vendor: nil, code: code) }
                return confirmed.connected || confirmed.listed ? Came(result: confirmed.status == "listed" ? "listed" : "connected")
                    : Came(result: "not_connected", status: confirmed.status)
            }
            // planque already holds the sign-in: approving connected it, with no second sign-in.
            return approved.status == "connected" || approved.status == "listed" ? Came(result: approved.status) : Came(result: "not_connected", status: approved.status)
        }
        let back = try await signInAtVendor(signInURL, grantID: grantID)
        guard let signedIn = PlanqueClient.signedIn(from: back), signedIn.grant == grantID, signedIn.tenant == tenant else { return Came(result: "no_code") }
        guard gen == accountGeneration else { return Came(result: "failed", why: "the account changed") }
        // Back from the vendor: connected only once planque says so, never because the page closed.
        connectStep = Words.Coach.checkingSignIn
        // The confirm is a routine route: its window opens now, after the vendor's page, so a slow sign-in can't outlast it.
        let connected = try await routineInWindow { try await self.confirmSignIn(grantID: grantID, vendor: nil, code: signedIn.code) }
        return connected.connected || connected.listed ? Came(result: "connected") : Came(result: "failed", why: Words.Connect.signCameBackConnection(status: "\(connected.status)"))
    }

    /// Coach heard the card's answer from tafs cloud: the card shows it's answered until the thread's
    /// words for it come, and the run that paused on it is followed to its end, which reads the thread again.
    private func setupAnswered(_ setupID: String, ref: String, decision: TafsCloud.ApprovalDecision, gen: Int) async {
        answered.insert(ref)
        if let session = decision.session { settleSetupChat(session) }
        if let run = decision.run { await followAnswered(setupID, run: run, gen: gen) } else { await loadSetupThread() }
    }

    /// An approval with nothing to sign and no Card, in the owner's words: nothing was approved.
    static func nothingToApprove(_ vendor: String) -> String {
        Words.Coach.nothingToApprove(vendor: "\(vendor)")
    }

    /// An approval signed earlier: connected, its Card confirmed in KIFF.
    static var alreadyApproved: String { Words.Coach.alreadyApproved }

    /// Whether this approval, as it reads now, was refused for the request itself: sent
    /// again unchanged it fails the same way (kiff/tafs#138). A grant planque failed can't
    /// be approved again either.
    func requestRefused(_ c: SetupComponent) -> Bool {
        guard let g = c.grant, let grant = grants.first(where: { $0.id == g }) else { return false }
        return grant.status == "failed" || refusedRequests.contains("\(c.id)|\(grant.digest)")
    }

    /// A refusal of the request, not of the moment: planque or KIFF answered 4xx (a tool
    /// name already in use, a field it won't take). Not a sign-in that lapsed (401, 403),
    /// a timeout or too many calls.
    static func refusesTheRequest(_ error: Error) -> Bool {
        guard case PlanqueClient.PlanqueError.server(let status, _, _) = error else { return false }
        return (400..<500).contains(status) && ![401, 403, 408, 429].contains(status)
    }

    /// Sign in again, for a grant whose sign-in was left: a new approval, one Face ID.
    func signInAgain(_ component: SetupComponent) async {
        guard let grant = component.grant else { return }
        lastError = nil
        shownTermsChanged = false
        // The sign-in card shows no terms: it approves the grant as the app last showed it.
        cardNotes[component.id] = nil
        let done = await connect(grantID: grant, shown: grants.first(where: { $0.id == grant })?.digest)
        if shownTermsChanged {
            cardNotes[component.id] = lastError
            lastError = nil
            return
        }
        // A connection that takes no approval now (signed in already, or past approving): tafs cloud
        // answers the card in the person's words, never planque's status ("This connection is listed.").
        // Where it can't be asked, the app's line stands (Android 1.27.8).
        if done == nil, notApprovable {
            let answeredByCloud = await notApprovableAnswered(component, grantID: grant)
            if answeredByCloud {
                lastError = nil
                return
            }
        }
        if let done, done.connected || done.listed {
            await answer(component, Words.Coach.Answer.signedInLower)
        } else if let e = lastError {
            await answer(component, "failed: \(e)")
        } else if done == nil {
            cardNotes[component.id] = quietStop ?? Words.Connect.nothingSignedIn
        }
    }

    /// Set by `connect` when the grant's status takes no approval (anything but pending, approved,
    /// signed in or signed out by its vendor): a sign-in card then asks tafs cloud for its words.
    private var notApprovable = false

    /// Asks tafs cloud about a sign-in card whose connection takes no approval now: its approval
    /// route takes a sign-in card too (docs/api.md). True once it answered Coach, with its note on
    /// the card; anything else (something to sign, no answer) leaves the card to the app.
    private func notApprovableAnswered(_ component: SetupComponent, grantID: String) async -> Bool {
        guard let s = setupTaf, let tenant = kiffTenant else { return false }
        let gen = accountGeneration
        let signer = self.signer
        let ref = cardRef(component.id)
        let session = setupThread.components.last { $0.ref == ref }?.session
        planque.tenant = tenant
        // The read proof: planque shows the grant to tafs cloud only as this phone; it signs and grants nothing there.
        let proof = try? await planque.grantsReadProof(signedBy: { try signer.signConfirmed($0) })
        guard gen == accountGeneration else { return false }
        let decision = try? await cloud.approval(s.id, component: component.id, body: .init(grant: grantID, session: session), proof: proof)
        guard gen == accountGeneration, let decision, decision.outcome == "answered" else { return false }
        cardNotes[component.id] = decision.note.flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 }
        await setupAnswered(s.id, ref: ref, decision: decision, gen: gen)
        return true
    }

    /// The taf a result hands over to, when this phone shows it.
    func taf(forAgent agent: String) -> UUID? { holderIDs[agent] }

    /// Whether the last connect opened the vendor's sign-in: the approval's answer says so.
    private var vendorSignedIn = false

    /// Why the last connect stopped before anything happened that Setup should hear of: the
    /// owner reads it on the card, which offers Approve again (kiff/tafs#236, item 1).
    private var quietStop: String?

    /// A line on a card whose tap ended without reaching Setup: why, in the owner's words
    /// (kiff/tafs#236). A tap always shows something: the vendor's sign-in, Setup's answer, or this.
    @Published private(set) var cardNotes: [String: String] = [:]

    /// Whether the last approval found terms other than those shown (kiff/tafs#115).
    @Published private(set) var shownTermsChanged = false

    /// The terms changed between the screen and the tap: the new ones are on screen now,
    /// nothing was signed, and the owner approves again.
    private func termsChanged() {
        shownTermsChanged = true
        lastError = Words.Version.outOfDateCard
    }

    /// The tafs tafs cloud said it set up that the list was read again for: one not listed yet
    /// is read for once.
    private var setUpTafs: Set<String> = []

    /// The versions tafs cloud said it made from an improvement, by taf and number, that the
    /// taf's Versions were read again for.
    private var versionsRead: Set<String> = []

    /// Coach's results, each tafs cloud's to hand over: it sets up a new taf, or makes an
    /// improved taf's next version, and answers the card itself; the phone only shows the
    /// answer. It reads the list again once for a taf it set up, and a taf's Versions once for
    /// a version it made, so it's there to try.
    private func followHandOvers() {
        var readList = false
        for shown in setupThread.components where shown.component.type == .result {
            let c = shown.component
            if c.taf?.improves != nil {
                guard let n = shown.answer?.outcome?.version, let tafID = improvedTaf(c) else { continue }
                if versionsRead.insert("\(tafID)#\(n)").inserted { Task { await loadVersions(tafID) } }
                continue
            }
            guard let id = shown.answer?.outcome?.tafID, let agent = c.taf?.agent else { continue }
            let listed = cloudTafs[agent] != nil || cloudTafs.values.contains { $0.id == id }
            if !listed, setUpTafs.insert(id).inserted { readList = true }
        }
        if readList { Task { await refresh() } }
    }

    /// The taf an improvement result improves, as this phone lists it: by its tafs id, else
    /// by its agent's, when Coach changed a taf it set up or found in this conversation
    /// (kiff/tafs#247).
    func improvedTaf(_ component: SetupComponent) -> UUID? {
        guard let taf = component.taf else { return nil }
        if let agent = cloudTafs.first(where: { $0.value.id == taf.improves })?.key, let id = self.taf(forAgent: agent) { return id }
        return taf.improves.flatMap { self.taf(forAgent: $0) } ?? self.taf(forAgent: taf.agent)
    }
}

/// The app's tabs, as the bar has them: the account, the tafs, the calls waiting on the owner,
/// and the record.
enum Tab: Hashable { case account, tafs, needsYou, record }

/// CI's screenshot run: `-screenshots YES -tab needs-you` opens the sample on a tab,
/// without asking for notifications.
extension AppModel {
    /// The words the owner is likely to say, so dictation spells them right (kiff/tafs#208):
    /// the account's taf names, the connected tools' names, the people it knows of, the packs
    /// and plans. Read each time dictation starts, so it follows the account's changes.
    var dictationHints: [String] {
        var words = ["tafs", "Coach", "KIFF", "Solo", "Team", "Company", ownerName]
        for taf in tafs {
            words.append(taf.name)
            words.append(contentsOf: taf.tools)
        }
        words.append(contentsOf: grants.map { KIFFMapping.vendorWords($0.vendor) })
        words.append(contentsOf: usage?.store?.packs.map(\.name) ?? [])
        return Dictation.cleaned(words)
    }
}

enum Screenshots {
    static var enabled: Bool { UserDefaults.standard.bool(forKey: "screenshots") }
    /// `-reduceMotion YES`, with `-screenshots YES`: the app moves as with Reduce Motion on (`Motion.reduced`), and
    /// UIKit's own animations are off. The UI tests pass it: an endless animation (a door's rim, the dial's
    /// breathing) kept the app from ever going idle, and XCTest waited a minute before each step.
    static var reduceMotion: Bool { enabled && UserDefaults.standard.bool(forKey: "reduceMotion") }
    /// `-screen taf` opens a taf's page, `-screen card` its Cards; `-screen new` the new-taf flow; `-screen solo` and
    /// `-screen add-tasks` the purchase screens, for the products in App Store Connect.
    static var screen: String? { UserDefaults.standard.string(forKey: "screen") }
    /// `-voice YES`, with `-screen chat`: the taf's chat with Talk drawn over the sample, as if tafs cloud said calls are on
    /// and consent A is given (docs/voice.md). `-call YES` adds the call's screen, listening. Nothing is read or sent.
    static var voice: Bool { enabled && UserDefaults.standard.bool(forKey: "voice") }
    /// `-talksFirst YES` with `-screen coach`: Coach before its tools, talking first, for its screenshot.
    static var talksFirst: Bool { enabled && UserDefaults.standard.bool(forKey: "talksFirst") }
    /// tafs cloud's `GET /v1/setup` with no Coach yet and its talks-first start: Coach's agent alone, as CoachTalksFirstTests
    /// reads it.
    static let talksFirstStart = ##"{"setup":null,"start":{"state":"to_give","scheme":"kiff.request.v1","agent_id":"setup","talks_first":true,"requests":[{"id":"draft","method":"POST","path":"/v1/me/agent-drafts","body":{"agent_id":"setup","label":"Coach","no_tools":true}}]}}"##
    static var call: Bool { voice && UserDefaults.standard.bool(forKey: "call") }
    /// `-turns YES`, with `-voice YES`: the sample's chat ends with a call's two turns, the person's said words and the
    /// voice's, as the chat draws them (`SpokenTurn`), for the screenshots beside the mockup's "After the call" frame.
    static var turns: Bool { voice && UserDefaults.standard.bool(forKey: "turns") }
    /// `-callEnds YES`, with `-call YES`: the call screen shows the UI test a way to have the server end the call, as the
    /// relay's end does (the UI test that the ended call's screen closes by itself), never on a clock.
    static var callEnds: Bool { call && UserDefaults.standard.bool(forKey: "callEnds") }
    /// `-small YES` with `-call YES`: the sample's call made small, the call bar over the chat; `-muted YES` mutes it.
    static var small: Bool { call && UserDefaults.standard.bool(forKey: "small") }
    static var muted: Bool { call && UserDefaults.standard.bool(forKey: "muted") }
    /// `-screen download -download preparing|ready|failed|none`: Download my data's row in that state, over the sample
    /// (no server), for its screenshots beside design/download-my-data-mockup.
    static var download: TafsCloud.DataExport? {
        guard enabled, let state = UserDefaults.standard.string(forKey: "download"),
              let status = TafsCloud.DataExport.Status(rawValue: state) else { return nil }
        return status == .ready
            ? TafsCloud.DataExport(status: .ready, at: "2026-12-08T17:00:00Z", size: 12_400_000, url: URL(string: "https://exports.example/tafs-data.zip"))
            : TafsCloud.DataExport(status: status, at: "2026-12-08T17:00:00Z")
    }
    /// `-screen products`: a product search's picks as their item card, for its screenshot beside
    /// design/product-cards-mockup frame 2. Example data from contracts/items-products.json; nothing here is real.
    static var productsItem: TafsCloud.TafItem? {
        guard enabled else { return nil }
        return try? JSONDecoder().decode(TafsCloud.TafItem.self, from: Data(productsSample.utf8))
    }
    /// A taf's Activity as design/typed-items-mockup frames 2 and 3 draw it, for their screenshots (`-screen items`,
    /// `-screen item-opened`): a case waiting on the person, a purchase on its way, a weekly result with its table and an
    /// invoice, frame 3's opened item. Example data in the served shape (contracts/taf-item.json): nothing here is real.
    static var typedItems: [TafsCloud.TafItem] {
        guard enabled else { return [] }
        return typedItemsSample.compactMap { try? JSONDecoder().decode(TafsCloud.TafItem.self, from: Data($0.utf8)) }
    }
    private static let typedItemsSample: [String] = [
        ##"{"schema":1,"taf":"taf-f1c70000000000000000","at":"2026-12-07T10:12:00Z","updated_at":"2026-12-07T10:12:00Z","version":{"n":1},"id":"case:sample_4821","kind":"case","kind_label":{"text":"Case","by":"taf"},"icon":"chat","title":{"text":"Refund for a torn jacket","by":"taf"},"state":{"code":"waiting_on_you","label":"Needs you","tone":"waiting_on_you"},"source":{"line":"From Léa Martin, by email · 10:12"},"preview":{"type":"text","text":"The jacket arrived torn. Can I get a refund?","by":"them"},"facts":[{"label":{"text":"Order","by":"taf"},"value":{"type":"text","text":"#4821"},"display":"#4821","card":true},{"label":{"text":"Amount","by":"taf"},"value":{"type":"money","amount_minor":6400,"currency":"EUR"},"display":"€64.00","card":true}],"steps":[{"text":"Message received","by":"taf","state":{"code":"done","label":"Done","tone":"done"},"at_display":"10:12"},{"text":"Order found","by":"taf","state":{"code":"done","label":"Done","tone":"done"},"at_display":"10:12"},{"text":"Your answer","by":"taf","state":{"code":"in_progress","label":"In progress","tone":"in_progress"},"current":true}],"steps_line":"2 of 3 done"}"##,
        ##"{"schema":1,"taf":"taf-f1c70000000000000000","at":"2026-12-07T10:12:00Z","updated_at":"2026-12-07T10:12:00Z","version":{"n":1},"id":"purchase:sample_shoes","kind":"purchase","kind_label":{"text":"Purchase","by":"taf"},"icon":"cart","title":{"text":"Trail running shoes, size 42","by":"taf"},"state":{"code":"in_progress","label":"On its way","tone":"in_progress"},"source":{"line":"Bought by Shop helper · Mon 14:02"},"headline":{"label":{"text":"Paid","by":"taf"},"value":{"type":"money","amount_minor":8900,"currency":"EUR"},"display":"€89.00"},"facts":[{"label":{"text":"Shop","by":"taf"},"value":{"type":"text","text":"running-shop.example"},"display":"running-shop.example","card":true},{"label":{"text":"Arrives","by":"taf"},"value":{"type":"text","text":"Fri 11 Dec"},"display":"Fri 11 Dec","card":true}],"steps":[{"text":"Ordered","by":"taf","state":{"code":"done","label":"Done","tone":"done"},"at_display":"Mon 14:02"},{"text":"Shipped","by":"taf","state":{"code":"done","label":"Done","tone":"done"},"at_display":"Tue 08:40"},{"text":"Delivered","by":"taf","state":{"code":"in_progress","label":"In progress","tone":"in_progress"},"current":true}],"steps_line":"2 of 3 done"}"##,
        ##"{"schema":1,"taf":"taf-f1c70000000000000000","at":"2026-12-07T10:12:00Z","updated_at":"2026-12-07T10:12:00Z","version":{"n":1},"id":"run_result:sample_week49","kind":"run_result","kind_label":{"text":"Weekly sales","by":"taf"},"icon":"chart","title":{"text":"Week 49","by":"taf"},"state":{"code":"done","label":"Done","tone":"done"},"source":{"line":"Made by Shop helper · Sun 20:00"},"headline":{"label":{"text":"Revenue","by":"taf"},"value":{"type":"money","amount_minor":431000,"currency":"EUR"},"display":"€4,310.00"},"facts":[{"label":{"text":"Orders","by":"taf"},"value":{"type":"count","n":87},"display":"87","card":true}],"preview":{"type":"table","by":"taf","columns":["Product","Sold","Revenue"],"rows":[["Wool scarf","31","€1,240"],["Linen shirt","22","€1,320"],["Canvas tote","34","€1,750"]]}}"##,
        ##"{"schema":1,"taf":"taf-f1c70000000000000000","at":"2026-12-07T10:12:00Z","updated_at":"2026-12-07T10:12:00Z","version":{"n":1},"id":"invoice:sample_118","kind":"invoice","kind_label":{"text":"Invoice","by":"taf"},"icon":"document","title":{"text":"INV-2026-118 for Atelier Nord","by":"taf"},"state":{"code":"done","label":"Done","tone":"done","note":{"text":"Sent to their accounts address, as the job says.","by":"taf"}},"source":{"line":"Made by Shop helper · Mon 09:04"},"preview":{"type":"image","src":"/v1/tafs/taf-f1c70000000000000000/items/invoice%3Asample_118/preview","alt":"first page of the PDF"},"headline":{"label":{"text":"Total","by":"taf"},"value":{"type":"money","amount_minor":125000,"currency":"EUR"},"display":"€1,250.00"},"facts":[{"label":{"text":"Due","by":"taf"},"value":{"type":"text","text":"Fri 8 Jan 2027"},"display":"Fri 8 Jan 2027","card":true},{"label":{"text":"Client","by":"taf"},"value":{"type":"text","text":"Atelier Nord"},"display":"Atelier Nord","card":true},{"label":{"text":"Hours","by":"taf"},"value":{"type":"count","n":25},"display":"25","card":true},{"label":{"text":"Rate","by":"taf"},"value":{"type":"money","amount_minor":5000,"currency":"EUR"},"display":"€50.00","card":true}],"steps":[{"text":"Hours read from the sheet","by":"taf","state":{"code":"done","label":"Done","tone":"done"},"at_display":"Mon 09:02"},{"text":"PDF made","by":"taf","state":{"code":"done","label":"Done","tone":"done"},"at_display":"Mon 09:03"},{"text":"Sent to the client","by":"taf","state":{"code":"done","label":"Done","tone":"done"},"at_display":"Mon 09:04"}],"steps_line":"3 of 3 done","links":[{"text":"The invoice","host":"drive.google.com","url":"https://drive.google.com/"}]}"##
    ]
    private static let productsSample = #"{"schema":1,"id":"products:srch_ex_01","kind":"products","kind_label":{"text":"Products","by":"tafs"},"icon":"cart","look":"products","taf":"taf-f1c70000000000000000","at":"2026-11-29T15:20:00.000Z","updated_at":"2026-11-29T15:21:00.000Z","version":{"n":1},"title":{"text":"A 55-inch TV under €600, delivered in Lyon","by":"them"},"state":{"code":"done","label":"Done","tone":"done"},"source":{"line":"by TV finder"},"headline":{"label":{"text":"Lowest found","by":"tafs"},"value":{"type":"money","amount_minor":37900,"currency":"EUR"},"display":"€379"},"facts":[{"label":{"text":"Shops searched","by":"tafs"},"value":{"type":"count","n":3},"display":"3","by":"tafs"},{"label":{"text":"Prices read","by":"tafs"},"value":{"type":"datetime","at":"2026-11-29T15:20:00Z"},"display":"29 Nov, 16:20","by":"tafs"}],"preview":{"type":"products","by":"tafs","how":{"text":"From the shops that answered, by price with delivery, delivery time and returns.","by":"tafs"},"items":[{"product":"prd_ex_a1","rank":1,"title":{"text":"55\" 4K LED TV, model A","by":"them"},"thumb":{"src":"/v1/thumbs/th_prd_ex_a1","alt":"55\" 4K LED TV, model A"},"price":{"value":{"type":"money","amount_minor":37900,"currency":"EUR"},"display":"€379"},"shop_domain":"tv-shop-a.example","open":{"route":"product","id":"prd_ex_a1"},"was":{"value":{"type":"money","amount_minor":39900,"currency":"EUR"},"display":"€399","by":"them"}},{"product":"prd_ex_b2","rank":2,"title":{"text":"55\" 4K QLED TV, model B","by":"them"},"thumb":{"src":"/v1/thumbs/th_prd_ex_b2","alt":"55\" 4K QLED TV, model B"},"price":{"value":{"type":"money","amount_minor":42900,"currency":"EUR"},"display":"€429","from":true},"shop_domain":"boutique-b.example","open":{"route":"product","id":"prd_ex_b2"}},{"product":"prd_ex_a3","rank":3,"title":{"text":"55\" 4K QLED TV, model C","by":"them"},"thumb":{"src":"/v1/thumbs/th_prd_ex_a3","alt":"55\" 4K QLED TV, model C"},"price":{"value":{"type":"money","amount_minor":44999,"currency":"EUR"},"display":"€449.99"},"shop_domain":"tv-shop-a.example","open":{"route":"product","id":"prd_ex_a3"}}]},"refs":{"run":"run_fixture"},"open":{"route":"item","id":"products:srch_ex_01"},"actions":[{"id":"ask","label":"Ask about it"},{"id":"search_again","label":"Search again"}]}"#
    /// `-screen calendar` opens Calendar on today in Day mode, `-screen calendar-week` in Week mode on
    /// today's week: today is in what's shown, so the Today pill is in its "already today" state. An
    /// iPad's whole-app sidebar selects its Calendar item; the phone opens it as Home's button does.
    static var calendar: CalendarState? {
        guard enabled else { return nil }
        let today = CalendarMath.today(in: AccountTime.zone)
        switch screen {
        case "calendar": return CalendarState(mode: .day, selected: today)
        case "calendar-week": return CalendarState(mode: .week, selected: today)
        default: return nil
        }
    }
    /// `-pack rayo`: the add-tasks screen with that pack alone, one screenshot a product.
    static var pack: String? { UserDefaults.standard.string(forKey: "pack") }
    /// `-narrow YES`: tafs laid out at Slide Over's width on an iPad, compact (kiff/tafs#210).
    static var narrow: Bool { UserDefaults.standard.bool(forKey: "narrow") }
    /// `-landscape YES`: the iPad's window turned to landscape, for its screenshots.
    static var landscape: Bool { UserDefaults.standard.bool(forKey: "landscape") }
    /// `-brief YES`: "Your brief" in Needs you's place, over the sample's own brief (Missions draft).
    static var brief: Bool { enabled && UserDefaults.standard.bool(forKey: "brief") }
    /// `-briefLabel money`: the brief filtered to that label from the start.
    static var briefLabel: String? { brief ? UserDefaults.standard.string(forKey: "briefLabel") : nil }
    /// `-briefUrgent YES`: the sample's brief with an urgent decision leading it.
    static var briefUrgent: Bool { brief && UserDefaults.standard.bool(forKey: "briefUrgent") }
    /// `-signedIn YES`: the iPad's sidebar laid out as for a signed-in account (its screens and
    /// Coach above the account), over the sample's tafs. A screenshot of the layout only: nothing
    /// is read from KIFF, and the screens it lists aren't opened.
    static var signedIn: Bool { enabled && UserDefaults.standard.bool(forKey: "signedIn") }
    /// `-browser YES`: browser batch 2's screens over the sample (docs/ios-app.md, "How a taf uses websites"): Connect apps'
    /// two ways and saved sign-ins, Needs you's sign-in cards, and a taf's setup with a cloud browser connection, from
    /// `Samples/connect-apps-browser.json`, `sign-ins.json` and `taf-setup-browser.json`, the sample taken as managing the taf.
    static var browser: Bool { enabled && UserDefaults.standard.bool(forKey: "browser") }
    /// `-allSites YES`: Connect apps' cloud browser with "and {count} more" already opened, every site shown.
    static var allSites: Bool { enabled && UserDefaults.standard.bool(forKey: "allSites") }
    /// `-sitesEnd YES`: Connect apps scrolled to the end of the cloud browser's sites, where "and {count} more" sits.
    static var sitesEnd: Bool { enabled && UserDefaults.standard.bool(forKey: "sitesEnd") }
    /// `-browserSheet YES`, with `-browser YES -screen setup`: the taf's browser connection that no version uses, opened.
    static var browserSheet: Bool { browser && UserDefaults.standard.bool(forKey: "browserSheet") }
    /// `-screen coach`: Coach mode open over the sample, as the reference set shows it.
    static var coach: Bool { enabled && (screen == "coach" || screen == "coach-chat") }
    /// `-screen coach-chat`: Coach open over the sample mid-conversation, its thread drawn though the sample
    /// starts no Coach (`SetupChatView` shows the thread, not the intro).
    static var coachChat: Bool { enabled && screen == "coach-chat" }
    /// The iPad sidebar's screen a `-screen` opens beside it: `usage` (Plan & usage), `connect-apps`.
    static var sidebarScreen: HomeSelection? {
        guard enabled else { return nil }
        switch screen {
        case "usage": return .usage
        case "connect-apps", "connect-app": return .connectApps
        default: return nil
        }
    }

    @MainActor static func turnToLandscape() {
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
            scene.requestGeometryUpdate(.iOS(interfaceOrientations: .landscapeRight)) { _ in }
        }
    }
    /// `-sampleReplySeconds 20`: the sample taf thinks, works and writes slowly enough for a UI
    /// test to see each part on a slow simulator.
    static var sampleReplySeconds: Double? {
        let s = UserDefaults.standard.double(forKey: "sampleReplySeconds")
        return enabled && s > 0 ? s : nil
    }
    /// `-sampleSendFails YES`: the sample taf's chat keeps each message as not sent, for a UI test that a
    /// message that couldn't go lets the pin go and the chat goes to its end, as on Android.
    static var sampleSendFails: Bool { enabled && UserDefaults.standard.bool(forKey: "sampleSendFails") }
    /// `-sampleReplyStepped YES`: the sample taf goes from one part of its answer to the next (working, writing, done) only
    /// when a UI test taps `sample-next`, so a slow simulator is slower, never too late to see a part.
    static var sampleReplyStepped: Bool { enabled && UserDefaults.standard.bool(forKey: "sampleReplyStepped") }
    /// `-sampleReplyLinks YES`: the sample taf's answer ends with a `tel:` link and an https link, each labelled with its own
    /// address, for a UI test that a link in an answer opens only through `PageLinks.ask` (no long-press Open Link).
    /// The https one shows readable, host first (`ChatLinks.shown`).
    static var sampleReplyLinks: Bool { enabled && UserDefaults.standard.bool(forKey: "sampleReplyLinks") }
    /// The two links `sampleReplyLinks` adds, as Markdown.
    static let sampleLinks = "[tel:+15551234](tel:+15551234) [https://shop.example/orders/5098](https://shop.example/orders/5098)"
    /// `-listSettlesOnReturn YES`: the list opens on its first taf, as for a person, and each
    /// time the app comes back its last taf moves to the top, as when another was used
    /// meanwhile: for a UI test that a pick stays open when the list settles (the 901 test).
    static var listSettlesOnReturn: Bool { enabled && UserDefaults.standard.bool(forKey: "listSettlesOnReturn") }

    /// The packs on sale, as KIFF lists them and the App Store prices them in France (each one's base price in App Store
    /// Connect), for the purchase screens' screenshots, among them each pack's review screenshot. The App Store writes a
    /// price the way the phone's language does ("21,49 €"), so the sample does too; and a pack's name is its count in the
    /// language's own digits ("3 000"), which `usage.pack_named` follows with "a pack of credits" in that language.
    /// `-pack 3000` shows one.
    static var packs: [(id: String, name: String, product: String, price: String)] {
        let onSale: [(credits: Int, euros: Decimal)] = [(1000, 21.49), (3000, 50), (12000, 200)]
        return onSale.map { pack in
            (id: "\(pack.credits)", name: pack.credits.formatted(.number.locale(Words.locale)),
             product: "bot.tafs.credits.\(pack.credits)", price: Self.euros(pack.euros))
        }
    }
    static func euros(_ amount: Decimal) -> String {
        amount.formatted(.currency(code: "EUR").locale(Words.locale))
    }
    /// `-screen card`: the Support replies taf's Card as KIFF would list it (kiff/tafs#211): a live one
    /// with its replies counted against the day's limit. No money moves in the new samples, so no amount.
    static func cards(_ taf: Taf) -> [TafCard] {
        let support = TafCard(id: "sample-support", title: Words.Sample.Card.refundsStripe, rules: taf.card.rules,
                              calls: CardTotal(limit: 40, used: 12, window: .day, remaining: 28))
        return [support]
    }

    /// Whether this run's screenshot is a purchase screen.
    static var purchases: Bool { enabled && (screen == "solo" || screen == "buy-credits") }
    /// `-samplePlans YES`: the sample sells KIFF's plans, as KIFF's Apple offering (contracts/kiff-offering-apple.json) at
    /// the sample's App Store prices, with no plan yet: for a UI test that Plan & usage's row, Settings and the iPad's
    /// sidebar all open the one plan cards screen.
    static var plans: Bool { enabled && UserDefaults.standard.bool(forKey: "samplePlans") }
    /// `-sampleAsks YES`: Needs you over the sample holds a computer's two requests for a version, one drawn with what stays and
    /// one that can't be read, and a held call of a taf this device doesn't name (`AppModel.loadSampleAsks`), for their UI tests.
    static var asks: Bool { enabled && UserDefaults.standard.bool(forKey: "sampleAsks") }
    /// `-sampleCoachCards YES`, with `-screen coach-chat`: Coach's chat over the sample holds a card with Approve headed by KIFF's
    /// title with the taf's job in it, and a change's card whose version goes live elsewhere a few seconds after it's drawn
    /// (`AppModel.loadSampleCoachCards`), for their UI tests and their films.
    static var coachCards: Bool { enabled && UserDefaults.standard.bool(forKey: "sampleCoachCards") }
    /// `-sampleTrialInstall YES`, with `-screen taf`: Support replies tries version 2 with a Card of its own, so its trial's Install
    /// asks on the sheet that draws that Card (`AppModel.loadSampleTrial`), for its UI test and its film.
    static var trialInstall: Bool { enabled && UserDefaults.standard.bool(forKey: "sampleTrialInstall") }
    /// `-sampleVersionSheet YES`, with `-screen taf`: Support replies' versions open, with a version 2 whose Card draft carries
    /// KIFF's lines and a version 3 that takes a Card away with none (`AppModel.loadSampleVersionSheet`), so Install opens the
    /// sheet that draws what its yes signs, and the one that refuses, for their UI test.
    static var versionSheet: Bool { enabled && UserDefaults.standard.bool(forKey: "sampleVersionSheet") }
    /// `-samplePlansOn solo`: the sample's account is on that plan already, so Plan & usage says Change plan and the others
    /// are its upgrades.
    static var plansOn: String? { plans ? UserDefaults.standard.string(forKey: "samplePlansOn") : nil }
    /// `-samplePlanUnpriced solo_max`: the App Store hasn't priced that plan, for a UI test that its card says why.
    static var unpriced: String? { plans ? UserDefaults.standard.string(forKey: "samplePlanUnpriced") : nil }
    static var offering: Offering? {
        guard var answer = (try? JSONSerialization.jsonObject(with: Data(offeringAnswer.utf8))) as? [String: Any],
              var items = answer["items"] as? [[String: Any]] else { return nil }
        if let on = plansOn {
            answer["billed_by"] = "apple"
            items = items.map { item in
                var item = item
                let current = item["id"] as? String == on
                item["current"] = current
                if current { item["buy"] = false } else { item["change"] = "upgrade" }
                return item
            }
        }
        answer["items"] = items
        guard let data = try? JSONSerialization.data(withJSONObject: answer) else { return nil }
        return try? JSONDecoder().decode(Offering.self, from: data)
    }
    /// KIFF's answer, as contracts/kiff-offering-apple.json has it.
    static let offeringAnswer = #"{"channel":"apple","store":"apple","country":"FR","items":[{"id":"solo","kind":"plan","name":"Solo","who":"For one person getting started: a few tafs that run now and then.","who_key":"plans.who_solo","credits":500,"line":"500 credits a month","bar_pct":4,"included":["500 credits a month for your tafs' runs","Coach, to set up about 4 new jobs a month","A run that fails on our side, and a trial of a new version, use no credits","Packs of credits on top, when a month runs out"],"product":"bot.tafs.solo.monthly","buy":true,"current":false},{"id":"solo_plus","kind":"plan","name":"Solo Plus","who":"For one person whose tafs run every day.","who_key":"plans.who_solo_plus","credits":3000,"line":"3,000 credits a month","bar_pct":25,"included":["3,000 credits a month for your tafs' runs","Coach, to set up about 4 new jobs a month","A run that fails on our side, and a trial of a new version, use no credits","Packs of credits on top, when a month runs out"],"product":"bot.tafs.soloplus.monthly","buy":true,"current":false,"badge":"New","badge_key":"plans.badge_new","featured":true},{"id":"solo_max","kind":"plan","name":"Solo Max","who":"For one person with many tafs that run all day.","who_key":"plans.who_solo_max","credits":12000,"line":"12,000 credits a month","bar_pct":100,"included":["12,000 credits a month for your tafs' runs","Coach, to set up about 4 new jobs a month","A run that fails on our side, and a trial of a new version, use no credits","Packs of credits on top, when a month runs out"],"product":"bot.tafs.solomax.monthly","buy":true,"current":false,"badge":"Best value","badge_key":"plans.badge_best_value"}],"words":{"renews":"Renews monthly until you cancel in your App Store subscriptions. Unused credits don't roll over; packs never expire.","per_month":"a month, VAT included"}}"#
    /// The plans' products at the sample's App Store prices, in euros as the phone's language writes them.
    static var planProducts: [StoreProduct] {
        let unpricedProduct = unpriced.flatMap { id in offering?.plans.first { $0.id == id }?.product }
        let all: [(String, Decimal)] = [("bot.tafs.solo.monthly", Decimal(string: "12.49") ?? 12), ("bot.tafs.soloplus.monthly", 49),
                                        ("bot.tafs.solomax.monthly", 149)]
        return all.filter { $0.0 != unpricedProduct }.map {
            StoreProduct(id: $0.0, displayName: $0.0, displayPrice: euros($0.1), subscription: .init(period: Words.Usage.month),
                         price: $0.1, currencyCode: "EUR")
        }
    }
    static let soloProduct = "bot.tafs.solo.monthly"
    static var store: KIFFClient.Usage.Store {
        let shown = packs.filter { pack == nil || $0.id == pack }
        return .init(appAccountToken: UUID(), soloProduct: soloProduct, packs: shown.map {
            .init(id: $0.id, name: $0.name, line: Words.Usage.packNamed(name: $0.name), appleProduct: $0.product)
        })
    }
    static var products: [StoreProduct] {
        packs.map { StoreProduct(id: $0.product, displayName: $0.name, displayPrice: $0.price) } +
            [StoreProduct(id: soloProduct, displayName: Words.Usage.solo, displayPrice: euros(10.99), subscription: .init(period: Words.Usage.month))]
    }
    static var tab: Tab {
        switch UserDefaults.standard.string(forKey: "tab") {
        case "needs-you": return .needsYou
        case "record": return .record
        case "account": return .account
        default: return .tafs
        }
    }
}

extension AppModel {
    /// Reads this device's readiness again: Check again, and the app coming back.
    func checkApprovalReadiness() {
        let now = readApprovalReadiness()
        if now != approvalReadiness { approvalReadiness = now }
    }

    /// This device can't approve now, so an approval's button is disabled. Sample mode signs
    /// nothing for real, so nothing is blocked there.
    var approvalBlocked: Bool { mode == .kiff && !approvalReadiness.isReady }

    /// Whether to say this device's approval key is gone. One state at a time: while the
    /// device itself can't approve (Face ID off for tafs, none enrolled), its words come
    /// first, since approving again needs it working; the lost key shows once it is.
    var showsApprovalKeyLost: Bool { approvalKeyLost && !approvalBlocked }
}

/// A search of the Record: what was asked, the pages read so far, and whether one is on its way
/// or failed.
struct RecordSearch {
    let q: String
    var pages: [TafsCloud.RecordSearchPage] = []
    var loading = false
    var error: String?
    var nextCursor: String? { pages.last?.next_cursor }
}
