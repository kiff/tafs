import SwiftUI

struct TafAvatar: View {
    let taf: Taf
    var size: CGFloat = 40

    var body: some View {
        Text(taf.initial)
            .font(Theme.display(size * 0.5))
            .foregroundColor(.white)
            .frame(width: size, height: size)
            .background(Theme.tafColor(taf.colorIndex))
            .clipShape(RoundedRectangle(cornerRadius: size * 0.3, style: .continuous))
            // Its doors (docs/doors.md): a lit rim while one is open.
            .overlay(DoorRim(rim: taf.avatarRim, size: size, color: Theme.tafColor(taf.colorIndex)))
            .accessibilityHidden(true)
    }
}

/// A taf's row in the tafs list (iPhone's Your tafs, the iPad's sidebar): the mascot's still for the taf's state, in
/// place of its initial (the validated stills, design/voice-f-mockup "Home, ten tafs"). Working while it runs, Needs you
/// while it waits, else Idle. Nothing in the list moves: `motion: .still`, so at most
/// one mascot moves on a screen. Bare, as the frame draws it: the still alone at the row's size, with no tile or line,
/// one shape on every device. Its doors (docs/doors.md) keep their lit rim while one is open, as tafs cloud serves it
/// (`avatar_rim`); with none open the row is the frame exactly. Every other screen keeps `TafAvatar`'s initial.
struct TafRowMascot: View {
    let taf: Taf
    var size: CGFloat = 40

    /// The still a taf's row draws for its state.
    static func face(_ taf: Taf) -> MascotState {
        switch taf.state {
        case .working: return .working
        case .waiting: return .needsYou
        default: return .idle
        }
    }

    var body: some View {
        MascotView(state: Self.face(taf), size: size, face: size, motion: .still)
            .frame(width: size, height: size)
            .overlay(DoorRim(rim: taf.avatarRim, size: size, color: Theme.tafColor(taf.colorIndex)))
            .accessibilityHidden(true)
    }
}

struct StateChip: View {
    let state: TafState

    var body: some View {
        Text(state.label)
            .font(.system(size: 12, weight: .medium))
            .padding(.horizontal, 10).padding(.vertical, 4)
            .foregroundColor(color)
            .background(color.opacity(0.15))
            .clipShape(Capsule())
    }

    private var color: Color {
        switch state {
        case .working: return Theme.ok
        case .waiting: return Theme.amber
        case .revoked, .halted: return Theme.no
        case .idle, .paused: return Theme.soft
        }
    }
}

struct Meter: View {
    let fraction: Double
    var color: Color = Theme.ok

    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .leading) {
                Capsule().fill(Theme.ink.opacity(0.1))
                Capsule().fill(color).frame(width: geo.size.width * min(max(fraction, 0), 1))
            }
        }
        .frame(height: 5)
        .accessibilityHidden(true)
    }
}

/// The header where a chat's day starts (`ChatTime.day`): Today, Yesterday, then the date, centred.
struct ChatDayHeader: View {
    let date: Date
    var body: some View {
        Text(ChatTime.day(date, calendar: AccountTime.calendar))
            .scaledFont(12, weight: .semibold, relativeTo: .caption).foregroundColor(Theme.dim)
            .frame(maxWidth: .infinity).padding(.top, 6)
            .accessibilityAddTraits(.isHeader)
    }
}

/// The small time under a chat message, on its side (`ChatTime.time`), in the account's zone.
struct ChatSentTime: View {
    let date: Date
    var body: some View {
        Text(ChatTime.time(date, zone: AccountTime.zone))
            .scaledFont(11, relativeTo: .caption2).monospacedDigit().foregroundColor(Theme.dim)
    }
}

struct Eyebrow: View {
    let text: String
    var color: Color = Theme.dim

    var body: some View {
        // Text's own tracking, before the font. Korean, Japanese, Chinese and Arabic keep the plain face with no tracking:
        // the monospaced face's wide spaces split "기억하는 것" into "기억하는   것" (the ko preview), and tracking cuts
        // Arabic's joined letters apart (the ar preview: "بـانـتـظـار ك").
        let ideographic = Eyebrow.ideographic(text)
        Text(Eyebrow.caps(text, locale: Words.locale))
            .tracking(ideographic ? 0 : 0.7)
            .scaledFont(12, design: ideographic ? .default : .monospaced, relativeTo: .caption)
            .foregroundColor(color)
    }

    /// The line in capitals by the app's language's own rules, not the device's and not Swift's locale-free ones: Turkish
    /// and Azerbaijani capitalise "i" as "İ" ("KİM", "İSTİFADƏ"), never "I". Georgian letters stay as written (Mkhedruli,
    /// never Mtavruli, which Georgian text isn't written in); a Latin name among them (KIFF, Card) still goes to capitals.
    nonisolated static func caps(_ text: String, locale: Locale) -> String {
        var out = ""
        var run = ""
        for character in text {
            if isGeorgian(character) {
                out += run.uppercased(with: locale)
                run = ""
                out.append(character)
            } else {
                run.append(character)
            }
        }
        return out + run.uppercased(with: locale)
    }

    /// Georgian script: Mkhedruli and Asomtavruli (U+10A0–10FF), Mtavruli (U+1C90–1CBF), Nuskhuri (U+2D00–2D2F).
    nonisolated static func isGeorgian(_ character: Character) -> Bool {
        guard let scalar = character.unicodeScalars.first?.value else { return false }
        return (0x10A0...0x10FF).contains(scalar) || (0x1C90...0x1CBF).contains(scalar) || (0x2D00...0x2D2F).contains(scalar)
    }

    /// Whether a line is written in Hangul, kana, Han or Arabic script, or in Devanagari, Bengali, Thai, Lao or Khmer, which a
    /// monospaced face and letter-spacing only pull apart (Arabic's letters join, so spacing them breaks the word; headstrokes and
    /// stacked marks break the same way). The same ranges on every app.
    static func ideographic(_ text: String) -> Bool {
        text.unicodeScalars.contains { s in
            (0x1100...0x11FF).contains(s.value) || (0x3040...0x30FF).contains(s.value) || (0x3130...0x318F).contains(s.value)
                || (0x3400...0x4DBF).contains(s.value) || (0x4E00...0x9FFF).contains(s.value) || (0xAC00...0xD7AF).contains(s.value)
                || (0x0600...0x06FF).contains(s.value) || (0x0750...0x077F).contains(s.value) || (0x08A0...0x08FF).contains(s.value)
                || (0xFB50...0xFDFF).contains(s.value) || (0xFE70...0xFEFF).contains(s.value)
                // Devanagari, Bengali, Thai, Lao and Khmer: headstrokes and stacked marks break the same way.
                || (0x0900...0x097F).contains(s.value) || (0x0980...0x09FF).contains(s.value) || (0x0E00...0x0E7F).contains(s.value)
                || (0x0E80...0x0EFF).contains(s.value) || (0x1780...0x17FF).contains(s.value)
        }
    }
}

/// The app's main button. Drivable: a drive reaches it by its own action (docs/drive.md).
struct PrimaryButtonStyle: PrimitiveButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        DriveButton(inner: PrimaryLook()).makeBody(configuration: configuration)
    }
}

/// How the main button looks.
struct PrimaryLook: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        StyledLabel(configuration: configuration)
    }

    private struct StyledLabel: View {
        let configuration: Configuration
        @Environment(\.isEnabled) private var isEnabled
        @State private var hovered = false

        var body: some View {
            // Not available yet, it stays readable on any ground: a neutral fill with the
            // ink's own soft colour, not the amber faded (kiff/tafs#206 6.1).
            configuration.label
                .scaledFont(16, weight: .semibold)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .padding(.horizontal, 18)
                .frame(maxWidth: .infinity, minHeight: 54)
                .foregroundColor(ink)
                .background(fill)
                .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                .onHover { hovered = Hover.shows($0) }
        }

        private var ink: Color { isEnabled ? Theme.amberInk : Theme.soft }

        @ViewBuilder private var fill: some View {
            if isEnabled {
                Theme.brand.opacity(Hover.primaryOpacity(pressed: configuration.isPressed, hovered: hovered))
            } else {
                Theme.dim.opacity(0.22)
            }
        }
    }
}

/// The app's outlined button. Drivable, as `PrimaryButtonStyle`.
struct OutlineButtonStyle: PrimitiveButtonStyle {
    var color: Color = Theme.ink
    /// Room on each side of the label, inside the outline: none for a full-width button; a button sized to its label
    /// (`.fixedSize()`) needs some, or its words touch the outline (the mockups' quiet pill, 12).
    var inset: CGFloat = 0

    func makeBody(configuration: Configuration) -> some View {
        DriveButton(inner: OutlineLook(color: color, inset: inset)).makeBody(configuration: configuration)
    }
}

/// How the outlined button looks.
struct OutlineLook: ButtonStyle {
    var color: Color = Theme.ink
    var inset: CGFloat = 0

    func makeBody(configuration: Configuration) -> some View {
        StyledLabel(configuration: configuration, color: color, inset: inset)
    }

    private struct StyledLabel: View {
        let configuration: Configuration
        let color: Color
        let inset: CGFloat
        @Environment(\.isEnabled) private var isEnabled
        @State private var hovered = false

        var body: some View {
            configuration.label
                .scaledFont(15, weight: .medium)
                .padding(.horizontal, inset)
                .frame(maxWidth: .infinity, minHeight: 48)
                .foregroundColor(color)
                .background(Theme.ink.opacity(Hover.outlineOpacity(pressed: configuration.isPressed, hovered: hovered && isEnabled)))
                .onHover { hovered = Hover.shows($0) }
                .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(color.opacity(0.4), lineWidth: 1))
                .opacity(isEnabled ? 1 : 0.4)
        }
    }
}

/// The pointer over a button, on the Mac (docs/mac-app.md, "The pointer"): the button lightens a
/// little, as a pressed one darkens. The iPad keeps its own pointer effects, so nothing shows there.
enum Hover {
    /// Whether the pointer being over a button shows: on the Mac build only.
    static func shows(_ inside: Bool, mac: Bool = ThisDevice.isMac) -> Bool { inside && mac }

    /// The main button's fill: full, a little lighter under the pointer, lighter still pressed.
    static func primaryOpacity(pressed: Bool, hovered: Bool) -> Double { pressed ? 0.8 : hovered ? 0.9 : 1 }

    /// The outlined button's wash of ink: none, a light one under the pointer, more pressed.
    static func outlineOpacity(pressed: Bool, hovered: Bool) -> Double { pressed ? 0.08 : hovered ? 0.04 : 0 }

    /// A plain button (a row, a link): as it is, a little faded under the pointer, more pressed.
    static func plainOpacity(pressed: Bool, hovered: Bool) -> Double { pressed ? 0.6 : hovered ? 0.8 : 1 }
}

struct Panel<Content: View>: View {
    var stroke: Color = Theme.line
    @ViewBuilder var content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 12) { content }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.panel)
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(stroke, lineWidth: 1))
            .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
    }
}

/// A panel that opens a screen: the whole panel takes the tap, its padding too, not only its
/// words and caret (the 755 retest), with the caret every row that opens something has.
struct PanelLink<Destination: View, Label: View>: View {
    @ViewBuilder var destination: () -> Destination
    @ViewBuilder var label: () -> Label

    var body: some View {
        NavigationLink {
            destination()
        } label: {
            Panel {
                HStack(spacing: 12) {
                    label()
                    Spacer(minLength: 8)
                    Image(systemName: "chevron.forward").scaledFont(13, weight: .semibold).foregroundColor(Theme.dim)
                        .accessibilityHidden(true)
                }
            }
            .contentShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
        }
        .buttonStyle(.drivablePlain)
    }
}

extension View {
    func screenBackground() -> some View {
        background(Theme.background.ignoresSafeArea())
    }

    /// The page's content as one column (docs/parity.md, "One layout on every app"): at most `cap` points wide, centred
    /// in the window, its text and rows aligned left inside it. On a window narrower than the cap nothing changes. Put
    /// it before `screenBackground()`, so the cream still reaches both edges.
    func pageColumn(_ cap: CGFloat) -> some View {
        frame(maxWidth: cap, alignment: .leading).frame(maxWidth: .infinity)
    }
}

/// How wide a page's column grows on a wide window, the same on every app (docs/parity.md, "One layout on every app"). No
/// page sets its own number: each takes one of these with `pageColumn`.
enum PageWidth {
    /// Reading pages: Account, Devices, People, Alerts, Chrome, Needs you, Connect apps, Plan & usage.
    static let reading: CGFloat = 720
    /// List pages: Overview, sharing, an app's connections.
    static let list: CGFloat = 980
    /// The recipe gallery.
    static let gallery: CGFloat = 640
    /// The Brief.
    static let brief: CGFloat = 1100
    /// Calendar.
    static let calendar: CGFloat = 1180
}

/// The time zone every time the app shows is in (kiff/tafs#211, 6.11): the KIFF account's,
/// the one that ends a Card's day and that holds' deadlines, Activity and the Record are
/// kept in, whatever zone this device is in. Without an account (sample mode, signed out)
/// it's the device's. Times sent to a server stay in ISO 8601, as they were.
enum AccountTime {
    /// Set on the main actor as the account loads, read wherever a time is drawn.
    /// `nonisolated(unsafe)`: written only when the account is read or signed out, and a
    /// formatter that reads it a moment early or late draws one frame in the other zone,
    /// which the next render puts right.
    nonisolated(unsafe) private(set) static var zone: TimeZone = .current

    /// The account's zone by its identifier; nil (no account) is the device's. An
    /// identifier this device doesn't know falls back to UTC, KIFF's own default.
    static func use(_ identifier: String?) {
        zone = identifier.map { TimeZone(identifier: $0) ?? TimeZone(identifier: "UTC")! } ?? .current
    }

    /// The zone's short name after a time (" CET") when the account's zone shows a
    /// different clock from this device's at that moment, so a travelling owner doesn't
    /// read it as their own local time; nothing when the clocks agree.
    static func label(at date: Date) -> String {
        guard zone.secondsFromGMT(for: date) != TimeZone.current.secondsFromGMT(for: date) else { return "" }
        return zone.abbreviation(for: date).map { " " + $0 } ?? ""
    }

    /// A calendar in the account's zone, for "today" and the day a time falls on.
    static var calendar: Calendar {
        var c = Calendar.current
        c.timeZone = zone
        return c
    }
}

extension Words {
    /// Whether the app's language has a locale of its own for figures and dates (`localeIdentifiers`: Arabic).
    /// Read from the language's code: a `Locale`'s identifier doesn't keep the `-u-ca-` it was made with.
    static var namesCalendar: Bool {
        localeIdentifiers[bundle.localizedString(forKey: "_language", value: "en", table: nil)] != nil
    }
}

extension Date.FormatStyle {
    /// This style in the app's language: its locale, and the calendar that locale names (Arabic:
    /// Gregorian, not the device's Hijri), as `Date.shown(_:)` does in the account's zone.
    var inAppLanguage: Date.FormatStyle {
        var style = self
        // Only where the language has a locale of its own (Arabic): any other language keeps the device's region.
        if Words.namesCalendar {
            style.locale = Words.locale
            style.calendar = Words.locale.calendar
        }
        return style
    }
}

extension Date {
    /// The time of day in the account's zone, in the same clock as the chat's own stamps (`ChatTime.time`): the
    /// device's 12- or 24-hour setting, in the app's language ("14:05", or "2:05 PM"), so a screen never shows two
    /// clock styles side by side (kiff/tafs#2195).
    var shortTime: String { shortTime(twentyFour: ChatTime.deviceUses24Hour()) }

    /// `shortTime` in a given clock, for tests and for a caller that already read the device's setting.
    func shortTime(twentyFour: Bool) -> String {
        ChatTime.time(self, zone: AccountTime.zone, twentyFour: twentyFour)
    }

    /// When something ends, in the account's zone: the time alone today, with its date on a
    /// later day, as the chat's timestamps are ("00:00", "1 Nov 2026, 00:00").
    var endsWords: String {
        AccountTime.calendar.isDateInToday(self) ? shortTime : shown(date: .abbreviated, time: .shortened)
    }

    /// `shortTime`, with the account zone's short name when it isn't this device's.
    var zonedShortTime: String { shortTime + AccountTime.label(at: self) }

    /// An "answer by" deadline in the account's zone (`ChatTime.deadline`): the time alone today, with its day on
    /// another, and the zone's short name when it isn't this device's.
    var zonedDeadline: String { ChatTime.deadline(self, calendar: AccountTime.calendar) + AccountTime.label(at: self) }

    /// `shown(date:time:)`, with the account zone's short name when it isn't this device's.
    func zonedShown(date: Date.FormatStyle.DateStyle, time: Date.FormatStyle.TimeStyle) -> String {
        shown(date: date, time: time) + AccountTime.label(at: self)
    }

    /// This date in a style, in the account's zone.
    func shown(date: Date.FormatStyle.DateStyle, time: Date.FormatStyle.TimeStyle) -> String {
        shown(Date.FormatStyle(date: date, time: time))
    }

    /// This date in a format style (such as `.dateTime.weekday(.wide)`), in the account's zone.
    func shown(_ style: Date.FormatStyle) -> String {
        var style = style
        style.timeZone = AccountTime.zone
        return formatted(style.inAppLanguage)
    }
}

/// tafs's own Terms and Privacy policy on kiff.dev, `/tafs/terms` and `/tafs/privacy`: the pages
/// Google's consent screen names, apart from KIFF's, as on Android (Android 1.27.8). Each opens in
/// the app's language where kiff.dev serves it (`/de/tafs/terms`), and in English otherwise, at the
/// unprefixed path, never `/en/`. A link to the English page from another language says so (`label`).
enum Legal {
    /// The languages kiff.dev serves tafs's Terms and Privacy in, besides English. Traditional Chinese (`zh-Hant`) is served
    /// under its language, `/zh/`, and Serbian in Latin script (`sr-Latn`) at `/sr/`: `Legal.language` is "zh" and "sr" for them.
    /// Brazilian Portuguese has its own pages, at the lower-case `/pt-br/` (`Legal.site`); any other Portuguese reads `/pt/`.
    static let translated: Set<String> = ["de", "es", "fr", "it", "nl", "pl", "pt", "pt-br", "ko", "ja", "et", "lt", "lv", "cs", "sk", "sl", "hu", "ro", "bg", "hr", "tr", "id", "vi", "th", "zh", "ar", "sr", "sq", "ka", "hy", "az", "bn", "he", "ca", "mk", "mn", "ne", "km", "lo", "tk", "hi", "ur"]

    static var terms: URL { page("terms") }
    static var privacy: URL { page("privacy") }
    /// KIFF's own Terms and Privacy: the account's, beside tafs's.
    static var kiffTerms: URL { kiffPage("terms") }
    static var kiffPrivacy: URL { kiffPage("privacy") }

    /// A KIFF page in `language` where it's served, else in English.
    static func kiffPage(_ name: String, language: String = Legal.site) -> URL {
        let prefix = translated.contains(language) ? "/\(language)" : ""
        return URL(string: "https://kiff.dev\(prefix)/\(name)")!
    }

    /// A page in `language` where it's served, else in English.
    static func page(_ name: String, language: String = Legal.site) -> URL {
        let prefix = translated.contains(language) ? "/\(language)" : ""
        return URL(string: "https://kiff.dev\(prefix)/tafs/\(name)")!
    }

    /// The language the app's own screens are written in.
    static var language: String { KIFFClient.appLanguage }

    /// The language kiff.dev's legal pages open in for the app's lines: `Legal.language`, except Brazilian Portuguese, which
    /// has its own pages at the lower-case `/pt-br/` (kiff.dev doesn't serve `/pt-BR/`). `Legal.language` stays "pt" for it,
    /// as KIFF's own pages and tafs cloud read it.
    static var site: String { site(catalog: Words.bundle.localizedString(forKey: "_language", value: "en", table: nil), language: language) }

    /// `site` for the catalog the lines are read from (`pt-BR`, as the catalog names it) and the app's language.
    static func site(catalog: String, language: String) -> String {
        catalog.replacingOccurrences(of: "_", with: "-").lowercased() == "pt-br" && language == "pt" ? "pt-br" : language
    }

    /// A link's words, saying the page is in English only when it opens in English and the app's
    /// lines aren't ("Terms (in English)", `settings.legal_in_english`).
    static func label(_ words: String, language: String = Legal.site) -> String {
        language == "en" || translated.contains(language) ? words : Words.Settings.legalInEnglish(label: words)
    }

    /// KIFF's status page, served apart from KIFF, so it answers when KIFF doesn't.
    static let status = URL(string: "https://status.kiff.dev")!

    /// "By signing in, you agree to KIFF's Terms … and its Privacy policy.", in the line's
    /// language, with the two names linked wherever that language puts them.
    static func agreement(_ line: String = Words.SignIn.agree(terms: "\u{1}", privacy: "\u{2}")) -> AttributedString {
        linked(line, [(Words.Settings.terms, terms), (Words.Settings.privacyPolicy, privacy)])
    }

    /// A line whose placeholders were filled with the markers `\u{1}`, `\u{2}`… in order, with each marker replaced by
    /// its link's words, linked: the line's language puts the links wherever it needs them.
    static func linked(_ line: String, _ links: [(words: String, url: URL)]) -> AttributedString {
        var out = AttributedString()
        var rest = Substring(line)
        let markers = links.indices.map { Character(UnicodeScalar(UInt8($0 + 1))) }
        while let i = rest.firstIndex(where: { markers.contains($0) }) {
            out += AttributedString(String(rest[..<i]))
            let (words, url) = links[markers.firstIndex(of: rest[i])!]
            var link = AttributedString(words)
            link.link = url
            out += link
            rest = rest[rest.index(after: i)...]
        }
        out += AttributedString(String(rest))
        return out
    }
}

/// While a refresh can't get through (the 930 test): one quiet line under the account's name,
/// with the status page beside it. Nothing when all is well.
struct UnreachableLine: View {
    let words: String
    /// Whether the app is still trying again by itself.
    var retrying = true

    var body: some View {
        HStack(spacing: 6) {
            Circle().fill(Theme.amber).frame(width: 7, height: 7)
            Text(retrying ? Words.Home.statusRetrying(words: "\(words)") : words).scaledFont(12).foregroundColor(Theme.dim)
            Link(Words.Home.status, destination: Legal.status).scaledFont(12, weight: .semibold)
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("unreachable")
    }
}

/// The ways out of KIFF this device offers, each confirmed first, so a stray tap never ends
/// the session. Cancel leaves everything as it is.
@MainActor
enum SignOutWay {
    case signOut, signInAgain

    var title: String {
        switch self {
        case .signOut: return Words.Settings.SignOutOfKiff.title
        case .signInAgain: return Words.Settings.SignInAgainConfirm.title
        }
    }

    var message: String {
        switch self {
        case .signOut: return Words.Settings.SignOutOfKiff.bodyDevice(device: "\(ThisDevice.kind)")
        case .signInAgain: return Words.Settings.SignInAgainConfirm.bodyDevice(device: "\(ThisDevice.kind)")
        }
    }

    var confirm: String {
        switch self {
        case .signOut: return Words.Settings.signOut
        case .signInAgain: return Words.Settings.SignInAgainConfirm.confirm
        }
    }
}

extension View {
    /// Sign-out stopped because this device's alerts couldn't be taken back (`AppModel.alertsStillOn`): it says so, with
    /// Try again, Sign out anyway, or Cancel, which leaves the person signed in. `then` runs once signed out.
    @MainActor
    func askingAlertsStillOn(_ model: AppModel, then: @escaping () -> Void = {}) -> some View {
        self.alert(Words.Alert.StillOnAfterSignOut.title(device: "\(ThisDevice.kind)"),
              isPresented: Binding(get: { model.alertsStillOn != nil }, set: { if !$0 { model.alertsStillOn = nil } }),
              presenting: model.alertsStillOn) { _ in
            Button(Words.Common.tryAgain) { Task { if await model.signOut() { then() } } }
            Button(Words.Alert.signOutAnyway, role: .destructive) { Task { if await model.signOut(anyway: true) { then() } } }
            Button(Words.Common.cancel, role: .cancel) {}
        } message: { why in
            Text(Words.Alert.StillOnAfterSignOut.body(why: why))
        }
    }

    /// Asks before `way` goes ahead; `go` runs only on its confirm.
    @MainActor
    /// `waiting`: what was written with no internet and hasn't gone, which signing out loses; then it says so, and "Stay
    /// signed in" comes first (as the Mac's and Windows').
    func confirmingSignOut(_ way: Binding<SignOutWay?>, waiting: Bool = false, go: @escaping (SignOutWay) -> Void) -> some View {
        alert(way.wrappedValue?.title ?? "", isPresented: Binding(get: { way.wrappedValue != nil }, set: { if !$0 { way.wrappedValue = nil } }),
              presenting: way.wrappedValue) { w in
            if waiting {
                Button(Words.Chat.Offline.staySignedIn, role: .cancel) {}
                Button(w == .signOut ? Words.Alert.signOutAnyway : w.confirm, role: .destructive) { go(w) }
            } else {
                Button(w.confirm, role: .destructive) { go(w) }
                Button(Words.Common.cancel, role: .cancel) {}
            }
        } message: { w in
            Text(waiting ? Words.Chat.Offline.signoutWaiting + "\n\n" + w.message : w.message)
        }
    }
}

/// Home's line about the plan, only when it needs the person: tafs cloud's `home_line` (from
/// 80%, while the tafs wait, and with no plan), in its words. It opens Plan & usage. Home stays
/// about the tafs.
struct PlanLine: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        if model.mode == .kiff, let b = model.balance, let words = b.homeLine {
            let color = UsageView.color(b.planTone, calm: Theme.amberText)
            Button { model.usageRequested = true } label: {
                HStack(spacing: 6) {
                    Circle().fill(color).frame(width: 7, height: 7)
                    Text(words).scaledFont(13).foregroundColor(color)
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 4)
                    Text(UsageView.title).scaledFont(12, weight: .semibold).foregroundColor(Theme.amberText)
                }
            }
            .buttonStyle(.drivablePlain)
            .accessibilityElement(children: .combine)
            .accessibilityHint(Words.Home.opensPlan(title: "\(UsageView.title)"))
            .accessibilityIdentifier("plan-line")
        }
    }
}

/// This phone can't approve until its person approves it again in their browser (its
/// approval key is gone, or KIFF holds another): said with the way out, in place of a button
/// that would fail. Refuse stays. While the browser hasn't answered, it shows the code to
/// check there, with Cancel. Sign in again stays as the fallback, for a KIFF without re-link.
struct ApprovalKeyLostLine: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.openURL) private var openURL
    @State private var starting = false
    @State private var signingOut = false
    @State private var confirming: SignOutWay?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let relink = model.relink {
                Text(Words.SignIn.waitingForBrowser(userCode: "\(relink.userCode)", device: "\(ThisDevice.kind)"))
                    .scaledFont(13).foregroundColor(Theme.soft)
                    .fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 8) {
                    Button(Words.Connect.openBrowserAgain) { openURL(relink.url) }
                        .buttonStyle(OutlineButtonStyle())
                    Button(Words.Common.cancel) { model.cancelRelink() }
                        .buttonStyle(OutlineButtonStyle(color: Theme.no))
                }
            } else if model.approvalViewOnly && model.noApprovalKeyHere {
                // No Face ID or Touch ID on this device (findings 1 and 5): a new sign-in can't make a key without one, so
                // Sign in again isn't offered. The line says where to add one; Check again makes the key and registers it.
                Text(model.approvalKeyLostWords)
                    .scaledFont(13).foregroundColor(Theme.soft)
                    .fixedSize(horizontal: false, vertical: true)
                Text(ApprovalReadiness.path(Biometry.kind))
                    .scaledFont(13, weight: .semibold).foregroundColor(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                Button {
                    starting = true
                    Task { _ = await model.registerLaterApprovalKey(); starting = false }
                } label: {
                    Text(starting ? Words.Common.starting : Words.Approval.checkAgain)
                }
                .buttonStyle(OutlineButtonStyle())
                .disabled(starting)
                .accessibilityIdentifier("approval-check-again")
            } else {
                Text(model.approvalKeyLostWords)
                    .scaledFont(13).foregroundColor(Theme.soft)
                    .fixedSize(horizontal: false, vertical: true)
                // A view-only session can't be re-linked: Sign in again alone, as on Android.
                if !model.approvalViewOnly {
                    Button {
                        starting = true
                        Task {
                            if let url = await model.startRelink() { openURL(url) }
                            starting = false
                        }
                    } label: {
                        Label(Words.NeedsYou.approveAgain, systemImage: Biometry.symbol)
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    .confirming()
                    .disabled(starting)
                }
                Button {
                    confirming = .signInAgain
                } label: {
                    Text(Words.NeedsYou.signInAgainInstead).scaledFont(13)
                }
                .buttonStyle(.drivablePlain)
                .foregroundColor(Theme.soft)
                .disabled(signingOut || starting)
                if let why = model.signOutError {
                    Text(why).scaledFont(12).foregroundColor(Theme.amber)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .accessibilityIdentifier("approval-key-lost")
        .confirmingSignOut($confirming, waiting: model.anyWaiting) { _ in
            signingOut = true
            // Signing out ends the session at KIFF, the old approval key with it; the
            // sign-in screen follows, and the next sign-in registers the new key.
            Task { _ = await model.signOut(); signingOut = false }
        }
        // Alerts that couldn't be taken back: ask before signing out.
        .askingAlertsStillOn(model)
    }
}

/// A chat refused for want of a plan (kiff/tafs#2190, as Android's and the Mac's): tafs cloud's words, Choose a plan and
/// Not now. It stays above the box until one is tapped or the next send. Solo's line isn't drawn here: what Solo gives is
/// said under Solo's own row in Plan & usage, where it's true.
struct PlanPrompt: View {
    let words: String
    let choose: () -> Void
    let notNow: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(words).scaledFont(14, weight: .semibold).foregroundColor(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 8) {
                Button(action: choose) { Text(Words.Usage.choosePlan).frame(maxWidth: .infinity) }
                    .buttonStyle(PrimaryButtonStyle())
                    .accessibilityIdentifier("plan-prompt.choose")
                Button(action: notNow) { Text(Words.Common.notNow).frame(maxWidth: .infinity) }
                    .buttonStyle(OutlineButtonStyle())
                    .accessibilityIdentifier("plan-prompt.not-now")
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(Theme.raised))
        .padding(.horizontal, 12)
        .padding(.bottom, 6)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("plan-prompt")
    }
}
