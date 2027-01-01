import SwiftUI
import UserNotifications

@main
struct TafsApp: App {
    @AppStorage(ThemePreference.key) private var theme = ThemePreference.system.rawValue
    @StateObject private var model = AppModel(store: SampleStore(), remembered: .standard)
    @UIApplicationDelegateAdaptor(PushDelegate.self) private var push
    @Environment(\.scenePhase) private var scenePhase
    /// The app went to the background since it was last active.
    @State private var wasAway = false
    private let lockScreen = LockScreen()
    /// The language picked in the app (Account › Language), so the screens follow it at once.
    @AppStorage(AppLanguage.key) private var language = ""

    init() {
        // The lines are read in the language picked in the app before anything is drawn.
        AppLanguage.apply()
        // tafs cloud's served words this phone keeps, over the build's lines, before anything is drawn (docs/ios-app.md).
        ServedWordsStore.shared.show()
        // The platform's currency data the watch relay strips amounts with, read once in the background.
        Task.detached(priority: .utility) { WatchAmount.warmUp() }
    }

    /// The direction a language draws in, from its own CLDR character order, never a list of ours: an empty pick is the
    /// device's language as the app ships it.
    static func direction(for language: String) -> LayoutDirection {
        AppLanguage.isRightToLeft(language.isEmpty ? AppLanguage.deviceLanguage(preferred: Locale.preferredLanguages) : language)
            ? .rightToLeft : .leftToRight
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(\.locale, language.isEmpty ? Words.locale : Words.locale(for: language))
                // No direction of SwiftUI's own: it takes UIKit's, which a pick turns (`AppLanguage.turn`). Told left to right
                // while the split view's UIKit views still held right to left, SwiftUI drew the sidebar mirrored (CI's iPad
                // recording at 386f8db), so the two are never set apart.
                // The route walk's hook (RouteWalk.swift): a debug build's, with `-routeWalk YES`.
                .routeWalk()
                .preferredColorScheme(ThemePreference(rawValue: theme)?.scheme)
                // The screenshots' narrow iPad window (kiff/tafs#210): Slide Over's width.
                .modifier(NarrowForScreenshots())
                .environmentObject(model)
                .tint(Theme.amber)
                // The Mac's window never goes narrower than the sidebar and a screen (docs/mac-app.md).
                .onAppear { MacWindow.apply() }
                // The screen locked: the approval window this phone holds closes at once.
                .onReceive(NotificationCenter.default.publisher(for: UIApplication.protectedDataWillBecomeUnavailableNotification)) { _ in
                    model.screenLocked()
                }
                .task {
                    #if canImport(CarPlay) && !targetEnvironment(macCatalyst)
                    // The car's scene reads the same model (docs/ios-app.md › CarPlay).
                    CarScene.model = model
                    #endif
                    // A call's Live Activity left by a process that's gone ends, and so does its call on tafs cloud.
                    await model.voice.endLeftovers()
                    // tafs cloud's "allow AI use first", from whatever route the person tried.
                    model.watchAIConsent()
                    if Screenshots.enabled {
                        if Screenshots.reduceMotion { UIView.setAnimationsEnabled(false) }
                        if Screenshots.landscape { Screenshots.turnToLandscape() }
                        await model.startSample()
                        return
                    }
                    // Once tafs cloud pushes held calls, the app doesn't post its own alert as well.
                    model.onHeldChanged = { [lockScreen, weak model] held, tafs, names in
                        lockScreen.update(held: held, tafs: tafs, names: names, notify: model?.alertsReady != true)
                        // Other held calls than the last read's: the watch is told too (`WatchPushRelay.heldChanged`).
                        if model?.mode == .kiff { WatchPushRelay.heldChanged(held.compactMap(\.kiffID)) }
                    }
                    model.requestPushToken = { PushDelegate.register() }
                    model.askNotificationPermission = { await PushDelegate.askPermission() }
                    model.notificationAuthorization = { await UNUserNotificationCenter.current().notificationSettings().authorizationStatus }
                    model.openNotificationSettings = {
                        if let url = URL(string: UIApplication.openNotificationSettingsURLString) { UIApplication.shared.open(url) }
                    }
                    push.onToken = { [weak model] token in Task { await model?.pushTokenArrived(token) } }
                    push.onHeldChanged = { [weak model] in await model?.refresh() }
                    push.onHoldAlert = { [weak model] hold in await model?.refreshUntilHeld(hold) }
                    push.onBrief = { [weak model] in await model?.loadBrief() }
                    push.onChange = { [weak model] change, taf in await model?.liveChange(change, cloudTafID: taf) }
                    push.onOpen = { [weak model] destination in model?.open(destination) }
                    Routes.shared.onOpen = { [weak model] destination in model?.open(destination) }
                    // From launch: renewals, refunds and purchases made elsewhere reach KIFF. Never in the screenshot
                    // sample, which shows its own products and buys nothing (`Purchases.startAtLaunch`).
                    model.purchases.startAtLaunch(screenshots: Screenshots.enabled)
                    await model.restore()
                    // A drive this phone left on when it closed is over (docs/drive.md).
                    await model.endLeftoverDrive()
                    PushDelegate.registerIfAllowed()
                }
        }
        // The Mac's menu bar (docs/mac-app.md).
        #if targetEnvironment(macCatalyst)
        .commands { MacCommands(model: model) }
        #endif
        .onChange(of: scenePhase) { phase in
            if phase == .background { wasAway = true }
            // A call's start that lands while the app is away opens nothing (docs/voice.md).
            model.voice.onScreen = phase == .active
            // The approval window this phone holds stays while the app is away, as on Android: only the
            // screen locking and KIFF's clock end it. Back on screen, KIFF's words for it are read again.
            if phase == .active { model.cameToForeground() }
            // Each touch renews a held approval window, at most every 30 seconds (the fingerprint session).
            if phase == .active { UseWatcher.install { model.usedApp() } }
            // A watch recording a put-away app's timer never erased goes (docs/watch-app.md).
            if phase == .active { WatchVoiceInbox.shared.sweepOlder() }
            // Back on screen: the served words kept, and a newer pack asked for at most once an hour (docs/ios-app.md).
            if phase == .active { ServedWordsStore.shared.opened() }
            // Back from the browser: a re-link waiting there asks KIFF again at once.
            if phase == .active, model.relink != nil { model.nudgeSignIn() }
            if phase == .active, model.mode == .kiff { Task { await model.refresh(); model.settleListOrder() } }
            // Back from Settings, or the watch has used tafs: what alerts need, said once (row 13).
            if phase == .active { Task { await model.checkAlertsOnReturn() } }
            // Back from Settings: whether this device can approve now (kiff/tafs#423).
            if phase == .active { model.checkApprovalReadiness() }
            if phase == .active, wasAway { wasAway = false; model.settleSampleOnReturn() }
        }
    }
}

struct RootView: View {
    @EnvironmentObject private var model: AppModel
    @ObservedObject private var drive = DriveSession.shared
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Environment(\.scenePhase) private var scenePhase
    /// The keyboard is up: the bar keeps off it.
    @State private var keyboardUp = false
    /// After the celebration, the three cards (docs/onboarding.md), once on this device.
    @AppStorage(Onboarding.cardsSeenKey) private var cardsSeen = false
    @State private var showingCards = false

    /// "You're connected" and the cards after it are showing: the AI consent and the time-zone question wait until they're
    /// gone, so neither opens under the celebration (as Android's `celebrating`, tafs#1675 and #1661). The order is the
    /// celebration, then the consent, then the zone.
    private var celebrating: Bool { (model.justConnected && model.mode == .kiff && !Screenshots.enabled) || showingCards }
    @State private var tab: Tab = Screenshots.enabled ? Screenshots.tab : .tafs
    /// The tabs opened so far: each is built the first time it's opened, then kept.
    @State private var opened: Set<Tab> = []
    /// A few seconds after the tafs are in: a phone with alerts on has said so by then, so the
    /// offer of alerts never flashes up on it.
    @State private var settled = false
    /// The window's size as the screens were last laid out, and a count that lays them out
    /// again: an iPad turned while tafs was away can come back laid out for the old
    /// orientation, with the sidebar's foot and ✦ placed for it (kiff/tafs#138, item 47).
    @State private var laidOut: CGSize = .zero
    @State private var layoutEpoch = 0
    /// The language picked in the app: a pick rebuilds the screens in its direction, on the tab the person was on.
    @AppStorage(AppLanguage.key) private var language = ""

    /// Whether Coach mode is offered (`AppModel.coachAvailable`).
    private var coachAvailable: Bool { model.coachAvailable }

    private static let tabs: [Tab] = [.account, .tafs, .needsYou, .record]

    /// Whether a keyboard notification is about this app's keyboard. Another's (a system alert's
    /// password field, an app beside this one) comes with `keyboardIsLocalUserInfoKey` false; a
    /// notification that doesn't say is this app's.
    static func ownKeyboard(_ note: Notification) -> Bool {
        note.userInfo?[UIResponder.keyboardIsLocalUserInfoKey] as? Bool ?? true
    }

    @ViewBuilder private func tabContent(_ t: Tab) -> some View {
        switch t {
        // A sidebar beside the open taf on a wide screen (kiff/tafs#85).
        case .tafs: TafsTab(tab: $tab)
        // "Your brief" in its place once there is one (Missions draft); Needs you, as today, otherwise.
        case .needsYou: NavigationStack { BriefView() }
        case .record: NavigationStack { RecordView() }
        case .account: SettingsView()
        }
    }

    private func showRequestedTab(_ requested: Tab?) {
        guard let requested else { return }
        tab = requested
        model.requestedTab = nil
    }

    var body: some View {
        Group {
            if model.signedIn {
                // The bar's tabs, each kept as it was left once opened; the bar along the
                // foot on a phone, a rail down the left on a wide screen (the taf layout).
                let rail = sizeClass == .regular
                if rail {
                    // On an iPad's full width, one sidebar for the whole app (the owner's layout):
                    // the mascot and its name at the top, every screen as an item, the tafs, and
                    // Coach and the account at its foot. The tabs open beside it.
                    HomeSplitView(tab: $tab, coachAvailable: coachAvailable || Screenshots.signedIn)
                        .onChange(of: tab) { _ = opened.insert($0); DriveWaits.emit("screen_shown") }
                } else {
                HStack(spacing: 0) {
                    // Below the tabs, not over them: a screen's own foot (a chat's field) stays
                    // above the bar.
                    VStack(spacing: 0) {
                        ZStack {
                            ForEach(Self.tabs, id: \.self) { t in
                                if opened.contains(t) || t == tab {
                                    tabContent(t)
                                        .opacity(t == tab ? 1 : 0)
                                        .allowsHitTesting(t == tab)
                                        .accessibilityHidden(t != tab)
                                }
                            }
                        }
                        // Off while the keyboard is up, as a tab bar is.
                        if !keyboardUp { TafsBar(tab: $tab, coachAvailable: coachAvailable, rail: false) }
                    }
                }
                .onChange(of: tab) { _ = opened.insert($0); DriveWaits.emit("screen_shown") }
                }
            } else {
                OnboardingView()
            }
        }
        .background(GeometryReader { g in
            Color.clear.onAppear { laidOut = g.size }.onChange(of: g.size) { laidOut = $0 }
        }.ignoresSafeArea())
        // What alerts need, over any screen (row 13).
        .modifier(AlertsPrompts())
        .onChange(of: scenePhase) { phase in
            guard phase == .active else { return }
            Task {
                // Once the window has settled: if the screens are still laid out for another
                // size, they're laid out again (the tab stays as it was).
                try? await Task.sleep(nanoseconds: 600_000_000)
                guard let window = UIApplication.shared.connectedScenes.compactMap({ ($0 as? UIWindowScene)?.keyWindow }).first else { return }
                let size = window.bounds.size
                if laidOut != .zero, abs(size.width - laidOut.width) > 1 || abs(size.height - laidOut.height) > 1 {
                    layoutEpoch += 1
                    laidOut = size
                }
            }
        }
        // Signed in just now, by KIFF or by pairing: the celebration, once, over the home screen.
        // With the new onboarding on, the three cards follow it in the same cover, then Home.
        .fullScreenCover(isPresented: Binding(get: { celebrating },
                                              set: { if !$0 { model.justConnected = false; showingCards = false } })) {
            if showingCards {
                OnboardingCards {
                    cardsSeen = true
                    showingCards = false
                    model.justConnected = false
                }
            } else {
                ConnectedView {
                    if Onboarding.showsCards(seen: cardsSeen) { showingCards = true } else { model.justConnected = false }
                }
            }
        }
        // The keyboard's shortcuts on every screen (kiff/tafs#210).
        // Off while Coach drives the app: a key the person presses then isn't a shortcut.
        // On the Mac they're the menu bar's (MacCommands), so they aren't here as well.
        .background { if model.signedIn && !drive.isOn && !ThisDevice.isMac { GlobalKeyCommands(tab: $tab, coachAvailable: coachAvailable) } }
        // Only this app's own keyboard: the system's "Sign in to Apple Account" alert, or another
        // app beside this one on an iPad, raises its own, and iOS tells this app too. The bar
        // stayed hidden under that alert, with nothing of this app's to type in.
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { if Self.ownKeyboard($0) { keyboardUp = true } }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { if Self.ownKeyboard($0) { keyboardUp = false } }
        // Both sizes keep the underlying taf and tab mounted while Coach opens.
        .overlay {
            // `-screen coach` draws Coach over the sample too, for the reference set.
            if coachAvailable || Screenshots.coach {
                if sizeClass == .regular { CoachPanel() }
                else { PhoneCoachPanel() }
            }
        }
        .onOpenURL { url in
            if url.host == "needs-you" { tab = .needsYou }
            // The call's Live Activity or Island, tapped: the call screen, over wherever the person was.
            if url.host == "call" { model.voice.makeSmall(false) }
        }
        // Alerts, offered once right after signing in, before any taf needs the owner (the 755 retest).
        .task(id: model.listLoaded) {
            settled = false
            guard model.listLoaded else { return }
            try? await Task.sleep(nanoseconds: 3_000_000_000)
            settled = !Task.isCancelled
        }
        // Not a sheet (the 789 retest): a sheet's content is built lazily, and SwiftUI built this one on
        // its async render thread at launch on iPad, where the main actor's check trapped. 772 and 789
        // crashed there, with and without detents. An overlay is part of the screen itself.
        .overlay {
            if settled && model.offerAlertsUpFront && !model.coachOpen {
                ZStack {
                    Color.black.opacity(0.35).ignoresSafeArea()
                        .onTapGesture { if !model.turningOnAlerts { model.answerAlertsOffer() } }
                    AlertsOfferSheet()
                        .frame(maxWidth: 520)
                        .clipShape(RoundedRectangle(cornerRadius: 28, style: .continuous))
                        .shadow(color: .black.opacity(0.2), radius: 24, y: 8)
                        .padding(16)
                }
                .transition(.opacity)
            }
        }
        // A tapped request for tasks: Usage, where it's answered, on its own screen (kiff/tafs#215).
        .sheet(isPresented: Binding(get: { model.signedIn && model.usageRequested }, set: { model.usageRequested = $0 })) {
            NavigationStack {
                UsageView()
                    .toolbar { ToolbarItem(placement: .confirmationAction) { Button(Words.Common.done) { model.usageRequested = false }.keyboardShortcut(.cancelAction) } }
            }
            .environmentObject(model)
        }
        // The plans to choose, on their own screen: the only one that draws the plan cards.
        .sheet(isPresented: Binding(get: { model.signedIn && model.plansRequested }, set: { model.plansRequested = $0 })) {
            NavigationStack {
                SoloView()
                    .toolbar { ToolbarItem(placement: .confirmationAction) { Button(Words.Common.done) { model.plansRequested = false }.keyboardShortcut(.cancelAction) } }
            }
            .environmentObject(model)
        }
        // Halt all, from a halt alert or from Siri when it needed the app (kiff/tafs#210).
        .sheet(isPresented: Binding(get: { model.signedIn && model.haltRequested }, set: { model.haltRequested = $0 })) {
            NavigationStack {
                HaltScreen(tafID: model.haltRequestedTaf)
                    .toolbar { ToolbarItem(placement: .confirmationAction) { Button(Words.Common.done) { model.haltRequested = false }.keyboardShortcut(.cancelAction) } }
            }
            .environmentObject(model)
        }
        // A new sign-in planque holds for its person's yes over the account it landed on, drawn before Face ID. Closing the
        // sheet is Not this account: nothing is sent.
        .sheet(item: Binding(get: { model.landedAsk }, set: { if $0 == nil { model.answerLandedAsk(false) } })) { ask in
            LandedAccountSheet(ask: ask) { model.answerLandedAsk($0) }
        }
        .onChange(of: model.requestedTab) { requested in showRequestedTab(requested) }
        .onAppear { showRequestedTab(model.requestedTab) }
        // The AI-data consent, full screen, before anything the person writes reaches the model:
        // after sign-in while it isn't given, and whenever tafs cloud refuses a turn for want of it.
        // Never under the celebration: it waits until "You're connected" and its cards are gone, and stays asked meanwhile.
        .fullScreenCover(item: Binding(get: { celebrating ? nil : model.aiConsentAsked },
                                       set: { if $0 == nil, !celebrating { model.aiConsentAsked = nil } })) { consent in
            AIConsentView(consent: consent).environmentObject(model)
        }
        // Talking to a taf (docs/voice.md): consent A's sheet and the call's screen, once for the whole app, so a chat
        // and Account's switch never both present them.
        .modifier(VoiceSurfaces(voice: model.voice))
        // The device's time zone, asked once (kiff/tafs#206 6.11).
        .alert(Words.Settings.TimeZoneOffer.title(zone: model.timeZoneOffer ?? ""), isPresented: Binding(
            get: { model.timeZoneOffer != nil && model.lastError == nil && !celebrating && model.aiConsentAsked == nil },
            set: { _ in }
        )) {
            Button(Words.Settings.TimeZoneOffer.use(zone: model.timeZoneOffer ?? "")) { Task { await model.answerTimeZoneOffer(use: true) } }
            Button(Words.Common.notNow, role: .cancel) { Task { await model.answerTimeZoneOffer(use: false) } }
        } message: {
            Text(Words.Settings.TimeZoneOffer.textDevice(device: ThisDevice.kind, zone: model.kiffAccount?.timeZone ?? "UTC"))
        }
        // A version a plain tap installs: what it changes, then Install or Cancel, with no Face ID (AppModel.TapInstall). On a
        // view of its own, not in this chain, so it shares no presentation with the screen's other alerts.
        .background { TapInstallAlert().environmentObject(model) }
        .alert(Words.Common.notDone, isPresented: Binding(
            get: { model.lastError != nil },
            set: { if !$0 { model.lastError = nil } }
        )) {
            Button(Words.Common.ok, role: .cancel) {}
        } message: {
            Text(model.lastError ?? "")
        }
        // A language picked in the app: the whole screen built again in its words, on the same tab (Settings stays open), so
        // no control keeps the old language's titles.
        .onChange(of: language) { _ in layoutEpoch += 1 }
        // The whole screen, ✦ and the panels with it, when it's laid out again.
        .id(layoutEpoch)
    }
}

/// The tap install's alert (`AppModel.askTapInstall`), on an empty view behind the screen.
private struct TapInstallAlert: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        Color.clear
            .accessibilityHidden(true)
            .alert(Words.Version.installTitle(version: "\(model.tapInstall?.n ?? 0)"), isPresented: Binding(
                get: { model.tapInstall != nil },
                set: { if !$0 { model.answerTapInstall(false) } }
            )) {
                Button(Words.Version.install) { model.answerTapInstall(true) }
                Button(Words.Common.cancel, role: .cancel) { model.answerTapInstall(false) }
            } message: {
                Text(model.tapInstall?.message ?? "")
            }
    }
}

/// `-narrow YES`: the whole app at Slide Over's width, compact, as in a narrow iPad window.
private struct NarrowForScreenshots: ViewModifier {
    func body(content: Content) -> some View {
        if Screenshots.narrow {
            content.frame(width: 320).environment(\.horizontalSizeClass, .compact)
                .frame(maxWidth: .infinity).background(Color.black)
        } else {
            content
        }
    }
}
