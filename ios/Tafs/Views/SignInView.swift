import SwiftUI


/// After signing in or pairing: a moment, not a flash. The computer and the phone, joined; the shared
/// words (`sign_in.connected`, `sign_in.connected_line`); one button into the app. The drawing has no text.
struct ConnectedView: View {
    let done: () -> Void

    var body: some View {
        VStack(spacing: 32) {
            Spacer(minLength: 0)
            SignInArt.connected
            VStack(spacing: 6) {
                Text(Words.SignIn.connected)
                Text(Words.SignIn.connectedLine)
            }
            .scaledFont(30, weight: .bold, design: .rounded, relativeTo: .title).foregroundColor(Theme.ink)
            .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
            .accessibilityElement(children: .combine)
            Button(Words.SignIn.letsGo, action: done)
                .buttonStyle(PrimaryButtonStyle())
                .frame(maxWidth: 320)
                .accessibilityIdentifier("signIn.letsGo")
            Spacer(minLength: 0)
        }
        .padding(32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .screenBackground()
    }
}

/// The sign-in's drawings, in shapes only: never a letter, a number or a word. The house style for the
/// app's other drawings (`Illustration`), which share its mark.
enum SignInArt {
    /// The app's mark: the brand's sweep (`Theme.brand`), as every drawing draws it.
    private static let mark = Theme.brand

    /// KIFF's sign-in: a card with the app's mark, two lines and its button, under a lock.
    static var kiff: some View {
        ZStack(alignment: .topTrailing) {
            Circle().fill(Theme.amber.opacity(0.16)).frame(width: 190, height: 190)
            VStack(alignment: .leading, spacing: 10) {
                RoundedRectangle(cornerRadius: 10, style: .continuous).fill(mark).frame(width: 34, height: 34)
                Capsule().fill(Theme.ink.opacity(0.85)).frame(width: 78, height: 8)
                Capsule().fill(Theme.ink.opacity(0.18)).frame(width: 58, height: 8)
                Spacer(minLength: 0)
                Capsule().fill(Theme.amber).frame(height: 26)
            }
            .padding(16)
            .frame(width: 122, height: 156)
            .background(RoundedRectangle(cornerRadius: 22, style: .continuous).fill(Color.white))
            .shadow(color: .black.opacity(0.14), radius: 16, y: 10)
            .offset(x: -34, y: 20)
            Image(systemName: "lock")
                .font(.system(size: 22, weight: .regular))
                .foregroundColor(Theme.ink)
                .frame(width: 50, height: 50)
                .background(Circle().fill(Color.white))
                .shadow(color: .black.opacity(0.12), radius: 10, y: 6)
        }
        .frame(width: 200, height: 200)
        .accessibilityHidden(true)
    }

    /// Joined: the computer and the phone, a check between them.
    static var connected: some View {
        ZStack {
            HStack(alignment: .bottom, spacing: 40) {
                VStack(alignment: .leading, spacing: 8) {
                    RoundedRectangle(cornerRadius: 9, style: .continuous).fill(mark).frame(width: 30, height: 30)
                    Capsule().fill(Theme.ink.opacity(0.8)).frame(width: 110, height: 8)
                    Capsule().fill(Theme.ink.opacity(0.18)).frame(width: 80, height: 8)
                    Spacer(minLength: 0)
                }
                .padding(16)
                .frame(width: 200, height: 136, alignment: .topLeading)
                .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(Color.white))
                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(Theme.ink, lineWidth: 3))
                RoundedRectangle(cornerRadius: 22, style: .continuous).fill(Color.white)
                    .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).stroke(Theme.ink, lineWidth: 3))
                    .frame(width: 80, height: 156)
            }
            Image(systemName: "checkmark")
                .font(.system(size: 22, weight: .bold))
                .foregroundColor(.white)
                .frame(width: 52, height: 52)
                .background(Circle().fill(Theme.amberText))
                .shadow(color: Theme.amber.opacity(0.35), radius: 14, y: 8)
                .offset(x: 60)
        }
        .accessibilityHidden(true)
    }
}

/// The bar's Account tab: the plan, the account and its settings.
struct SettingsView: View {
    /// The language picked in the app, so the line about its direction shows as soon as it's picked.
    @AppStorage(AppLanguage.key) private var chosenLanguage = ""
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    @State private var atEnd = false
    @State private var confirming: SignOutWay?
    /// `-screen alerts`: the screenshots open Alerts by themselves.
    @State private var openAlerts = Screenshots.enabled && Screenshots.screen == "alerts"
    /// `-tab account -screen devices`: Devices pushed in Account, over the sample, for the reference set.
    @State private var openDevices = Screenshots.enabled && Screenshots.screen == "devices"
    /// `-tab account -screen connect-apps`: Connect apps pushed in Account, over the sample's apps list (the store shot,
    /// as the iPad's and the Mac's), or over browser batch 2's with `-browser YES`.
    @State private var openConnectApps = Screenshots.enabled && Screenshots.screen == "connect-apps"
    /// A screen of Settings asked for by name (`AppModel.requestedAccountPage`), and deleting
    /// the account, which is its own sheet.
    @State private var opened: AppModel.AccountPage?
    @State private var deletingAccount = false

    var body: some View {
        NavigationStack {
            List {
                Section(Words.Settings.yourAccount) {
                    LabeledContent(Words.Settings.mode, value: modeText)
                    if model.mode == .kiff, let account = model.kiffAccount {
                        NavigationLink { AccountView(account: account, done: { dismiss() }).environmentObject(model) } label: { LabeledContent(Words.Settings.kiffAccount, value: account.name) }
                        // Who is signed in, said once: an account named after its owner's email
                        // (a Solo account) has no second line. Its id is on the account's own screen.
                        if let email = AccountLines.signedInAs(account) { LabeledContent(Words.Settings.signedInAs, value: email) }
                        // Account › Brand: the signed brand kit, in tafs cloud's words; shown once its read gives a title.
                        BrandRow()
                    }
                }
                if model.mode == .kiff {
                    Section(Words.Settings.peopleApps) {
                        NavigationLink(PeopleGroupsView.title) { PeopleGroupsView() }
                        NavigationLink(DevicesView.title) { DevicesView() }
                        // Chrome (docs/chrome.md): only once planque offers Chromes.
                        if model.chromes != nil { NavigationLink(ChromesView.title) { ChromesView() } }
                        NavigationLink(ConnectAppsView.title) { ConnectAppsView() }
                        // Files (docs/files.md): every file the account's tafs delivered.
                        NavigationLink(FilesView.title) { FilesView(store: CloudFilesStore(cloud: model.cloud)) }
                    }
                    .task { await model.refreshChromes() }
                }
                // The plan, on a KIFF account; and over the plans' sample (`-samplePlans`), so the screenshots and the UI
                // tests reach Plan & usage from here as a person does.
                if model.mode == .kiff || Screenshots.plans {
                    Section(Words.Settings.plan) {
                        NavigationLink { UsageView() } label: { PlanRow(balance: model.balance) }.accessibilityIdentifier("plan-card")
                    }
                }
                // What a new Coach conversation offers, as tafs cloud keeps it: its words say what the
                // switch does now. Enabled for the people who manage the account's tafs.
                if model.mode == .kiff, model.mayUseCoach, let shown = model.suggestions {
                    Section(Words.Coach.title) {
                        Toggle(isOn: Binding(get: { shown.show }, set: { on in Task { await model.setSuggestions(on) } })) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(Words.Settings.showSuggestions)
                                if !shown.words.isEmpty { Text(shown.words).scaledFont(13).foregroundColor(Theme.soft) }
                            }
                        }
                        .disabled(!model.canManageCards || model.suggestionsBusy)
                        .drivable(Words.Settings.showSuggestions, role: .toggle, id: "show-suggestions") { Task { await model.setSuggestions(!shown.show) } }
                        .accessibilityIdentifier("show-suggestions")
                        if let why = model.suggestionsError { Text(why).scaledFont(13).foregroundColor(Theme.no) }
                    }
                }
                Section {
                    NavigationLink(NotificationSettingsView.title) { NotificationSettingsView() }
                }
                Section(Words.Settings.themeTitle) { ThemePicker() }
                // The language tafs's lines are in, by its own name, and Change language opens the
                // app's own list, as on Android: on a Mac too, which has no Settings › tafs page.
                Section(Words.Settings.languageTitle) {
                    LabeledContent(Words.Settings.languageTitle, value: AppLanguage.name())
                        .accessibilityIdentifier("settings.language")
                    NavigationLink { LanguagePicker() } label: { Text(Words.Settings.changeLanguage).foregroundColor(Theme.amberText) }
                        .accessibilityIdentifier("settings.change-language")
                }
                // The AI-data consent: given, with Withdraw; not given, its screen. tafs cloud's words.
                if model.mode == .kiff, model.aiConsent?.drawable == true {
                    Section { AIConsentRow() }
                }
                // Voice (docs/voice.md): a switch, on while consent A is given. Shown once tafs cloud says calls are on.
                if model.mode == .kiff {
                    VoiceAccountSection(voice: model.voice)
                }
                if model.mode == .kiff {
                    // How signing in keeps the taf's actions checked sits with sign-in itself (docs/parity.md, "One layout
                    // on every app"): an explanation beside its action, never a section of its own.
                    Section(Words.Settings.SignInCode.title) {
                        CodeSignInRow()
                        signInExplained
                    }
                    Section {
                        NavigationLink { TimeZonePicker() } label: { LabeledContent(Words.Settings.timeZoneTitle, value: model.kiffAccount?.timeZone ?? "UTC") }
                    }
                    YourDataSection()
                }
                // How tafs works: one entry, the three cards again with the privacy and terms pages (docs/onboarding.md).
                Section {
                    NavigationLink(Words.Onboarding.howItWorks) { HowTafsWorksView() }
                        .accessibilityIdentifier("howItWorks")
                }
                // tafs's own pages, in English only for now: outside English the rows say so (Android 1.27.8).
                Section(Words.Settings.legal) {
                    Link(Legal.label(Words.Settings.terms), destination: Legal.terms)
                    Link(Legal.label(Words.Settings.privacyPolicy), destination: Legal.privacy)
                }
                Section(Words.Settings.about) {
                    LabeledContent(Words.Settings.version, value: Self.versionLabel())
                    Text(Words.Home.tagline).foregroundColor(Theme.dim)
                }
                Section(Words.Settings.accountActions) {
                    if model.mode == .sample {
                        // Leaves the sample for the welcome, its tick and Continue: the one way to sign in.
                        Button(Words.SignIn.withKiff) { Task { if await model.signOut() { dismiss() } } }
                        signInExplained
                    }
                    Button(model.mode == .kiff ? Words.Settings.signOut : Words.Settings.clearSample, role: .destructive) {
                        if model.mode == .kiff { confirming = .signOut }
                        else { Task { if await model.signOut() { dismiss() } } }
                    }
                    .confirming()
                    if let why = model.signOutError { Text(why).foregroundColor(Theme.no) }
                }
                Color.clear.frame(height: 1).listRowBackground(Color.clear).onAppear { atEnd = true }.onDisappear { atEnd = false }
            }
            .scrollContentBackground(.hidden)
            .pageColumn(PageWidth.reading)
            .screenBackground()
            .overlay(alignment: .bottom) {
                if !atEnd { Image(systemName: "chevron.down").foregroundColor(Theme.dim).padding(8).frame(maxWidth: .infinity).background(LinearGradient(colors: [.clear, Theme.background], startPoint: .top, endPoint: .bottom)).allowsHitTesting(false) }
            }
            .navigationTitle(Words.Settings.title)
            .task(id: model.mode) { await model.loadSuggestions() }
            .navigationDestination(isPresented: $openAlerts) { NotificationSettingsView().environmentObject(model) }
            .navigationDestination(isPresented: $openDevices) { DevicesView().environmentObject(model) }
            .navigationDestination(isPresented: $openConnectApps) { ConnectAppsView().environmentObject(model) }
            .navigationDestination(isPresented: Binding(get: { opened != nil }, set: { if !$0 { opened = nil } })) { requestedPage }
            .sheet(isPresented: $deletingAccount, onDismiss: { if model.mode != .kiff { dismiss() } }) {
                DeleteAccountView().environmentObject(model)
            }
            .onAppear { take(model.requestedAccountPage) }
            .onChange(of: model.requestedAccountPage) { take($0) }
            .confirmingSignOut($confirming, waiting: model.anyWaiting) { _ in
                Task { if await model.signOut() { dismiss() } }
            }
            // Alerts that couldn't be taken back: ask before signing out (Try again, Sign out anyway).
            .askingAlertsStillOn(model) { dismiss() }
        }
    }

    /// How a signed-in account's actions are checked, beside signing in: the sign-in section, or Sign in with KIFF.
    private var signInExplained: some View {
        Text(Words.SignIn.everyActionTafTakesGoes(device: "\(ThisDevice.kind)"))
            .scaledFont(14).foregroundColor(Theme.soft)
            .accessibilityIdentifier("settings.sign-in-explained")
    }

    @ViewBuilder private var requestedPage: some View {
        switch opened {
        case .people?: PeopleGroupsView()
        case .devices?: DevicesView()
        case .apps?: ConnectAppsView()
        case .alerts?: NotificationSettingsView()
        case .timeZone?: TimeZonePicker()
        case .deleteAccount?, nil: EmptyView()
        }
    }

    /// Opens the screen asked for by name, and clears the request.
    private func take(_ page: AppModel.AccountPage?) {
        guard let page else { return }
        if page == .deleteAccount { deletingAccount = true } else { opened = page }
        model.requestedAccountPage = nil
    }

    static func versionLabel(bundle: Bundle = .main) -> String {
        let version = bundle.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "–"
        guard let build = bundle.object(forInfoDictionaryKey: "CFBundleVersion") as? String, !build.isEmpty else { return version }
        return "\(version) (\(build))"
    }

    private var modeText: String {
        switch model.mode {
        case .kiff: return Words.Settings.modeKiff
        case .sample: return Words.Settings.modeSample
        case .signedOut: return Words.Settings.modeSignedOut
        }
    }
}

/// Settings' Plan card: tafs cloud's `plan_line`, in `plan_tone`'s colour, and Plan & usage
/// under it; just the title until the balance is read, or from a tafs cloud without it.
struct PlanRow: View {
    let balance: TafsCloud.Balance?

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            if let balance, let line = balance.planLine {
                Text(line).scaledFont(16, weight: .semibold).foregroundColor(UsageView.color(balance.planTone))
                    .fixedSize(horizontal: false, vertical: true)
                Text(UsageView.title).scaledFont(13).foregroundColor(Theme.amberText)
            } else {
                Text(UsageView.title).foregroundColor(Theme.ink)
            }
        }
        .padding(.vertical, 2)
    }
}

/// The KIFF account's details (kiff/tafs#206 6.9): its name, id, email and time zone, and at
/// the bottom, set apart, deleting it. Deleting stays in the app (App Store Review Guideline
/// 5.1.1(v)); it is never next to an everyday action.
struct AccountView: View {
    @EnvironmentObject private var model: AppModel
    let account: KIFFClient.Account
    /// Closes Settings, once the account is gone.
    let done: () -> Void
    @State private var deletingAccount = false

    var body: some View {
        List {
            Section {
                LabeledContent(Words.Settings.kiffAccount, value: account.name)
                if account.name != account.slug {
                    LabeledContent(Words.Settings.accountId, value: account.slug)
                }
                if let email = AccountLines.signedInAs(account) {
                    LabeledContent(Words.Settings.signedInAs, value: email)
                }
            }
            Section {
                // A Card's day ends at midnight here, and every time the owner reads is in it
                // (kiff/tafs#96, #206 6.11); set from the device as a signed setup call.
                NavigationLink { TimeZonePicker() } label: { LabeledContent(Words.Settings.timeZoneTitle, value: zone) }
                if zone != TimeZone.current.identifier {
                    Button(Words.Settings.useDeviceZone(device: "\(ThisDevice.kind)", identifier: "\(TimeZone.current.identifier)")) {
                        Task { await model.useThisDevicesTimeZone() }
                    }
                }
                if let why = model.timeZoneError {
                    Text(why).scaledFont(13).foregroundColor(Theme.no)
                }
            } footer: {
                Text(Words.Settings.TimeZone.usesThis)
            }
            // Their own copy, for their rights of access and portability: Download my data where tafs cloud offers it.
            YourDataSection()
            if model.mayDeleteAccount { Section {
                Button(Words.Settings.DeleteAccount.row, role: .destructive) { deletingAccount = true }.confirming()
            } footer: {
                Text(Words.SignIn.deletesEveryTafRunsChats)
            } }
        }
        .scrollContentBackground(.hidden)
        .pageColumn(PageWidth.reading)
        .screenBackground()
        .navigationTitle(Words.Settings.kiffAccount)
        .sheet(isPresented: $deletingAccount, onDismiss: { if model.mode != .kiff { done() } }) {
            DeleteAccountView().environmentObject(model)
        }
    }

    /// The account's time zone as KIFF holds it now.
    private var zone: String { model.kiffAccount?.timeZone ?? account.timeZone ?? "UTC" }
}

/// What Account says of who is signed in, each thing once.
enum AccountLines {
    /// The email under the account's name; none when the account is named after it (a Solo
    /// account), so it isn't shown twice, or when KIFF sent none.
    static func signedInAs(_ account: KIFFClient.Account) -> String? {
        guard let email = account.email?.trimmingCharacters(in: .whitespacesAndNewlines), !email.isEmpty else { return nil }
        return email.caseInsensitiveCompare(account.name.trimmingCharacters(in: .whitespacesAndNewlines)) == .orderedSame ? nil : email
    }

    /// People & groups' first line: the account and how many people; the count alone when the
    /// account is named after its one owner.
    static func people(_ account: KIFFClient.Account, count: Int) -> String {
        let people = Words.People.count(count: count)
        return signedInAs(account) == nil && account.email?.isEmpty == false ? people : "\(account.name) · " + people
    }
}
