// Not on the Mac: Live Activities are unavailable to a Mac Catalyst build (docs/mac-app.md).
#if !targetEnvironment(macCatalyst)
import ActivityKit
import Foundation
import SwiftUI

/// The Live Activity for the held call that needs the owner first: on the lock
/// screen and in the Dynamic Island, with its countdown. Shared by the app and
/// its widget extension. Every word is the app's, in the person's language, carried here: the extension has none of its own.
struct HeldActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var tafName: String
        var tafInitial: String
        /// What the call would do, how much, and why it waits: private, so never shown while the phone is locked.
        var summary: String
        var amount: String?
        var reason: String
        var expiresAt: Date
        /// How many calls are waiting in all.
        var waiting: Int
        /// `alert.taf_needs_you` for the taf, the title once unlocked.
        var title: String
        /// `alert.needs_you`, the title while locked: it names no taf.
        var lockedTitle: String
        /// `needs_you.more_need_you` for the others waiting besides this one, else nil.
        var waitingLine: String?
    }
}

/// A line of a hold that is private (its amount, what it does, why it waits): redacted while the phone is locked. iOS
/// redacts a `.privacySensitive()` view on a locked lock screen; where the privacy reason is set, it's masked here as well, so
/// the value is never drawn under it, whatever the redaction looks like.
struct HeldPrivateText: View {
    let text: String
    let font: Font
    let color: Color
    @Environment(\.redactionReasons) private var reasons

    // Written out: the private environment value would make the memberwise one private to this file.
    init(text: String, font: Font, color: Color) {
        self.text = text
        self.font = font
        self.color = color
    }

    var body: some View {
        Text(reasons.contains(.privacy) ? Self.mask : text)
            .font(font).foregroundColor(color).lineLimit(1)
            .privacySensitive()
    }

    /// The same for every value, so nothing of it shows, not even its length.
    static let mask = "••••"
}

/// The title: the taf's name once unlocked, `alert.needs_you` under the privacy reason (a locked phone), so it names no taf.
struct HeldTitleText: View {
    let title: String
    let lockedTitle: String
    let font: Font
    let color: Color
    @Environment(\.redactionReasons) private var reasons

    // Written out: the private environment value would make the memberwise one private to this file.
    init(title: String, lockedTitle: String, font: Font, color: Color) {
        self.title = title
        self.lockedTitle = lockedTitle
        self.font = font
        self.color = color
    }

    var body: some View {
        Text(reasons.contains(.privacy) ? lockedTitle : title).font(font).foregroundColor(color).lineLimit(1)
    }
}

/// The held call on the lock screen: the title and the countdown to KIFF's `expires_at` always; the amount, summary and
/// reason only once unlocked (`design/hold-you-cant-miss-mockup`, the iPhone pair). A tap opens Needs you.
struct HeldLockScreenView: View {
    let state: HeldActivityAttributes.ContentState

    static let ink = Color(red: 0x1B / 255.0, green: 0x17 / 255.0, blue: 0x26 / 255.0)
    static let dim = Color(red: 0x8A / 255.0, green: 0x84 / 255.0, blue: 0x96 / 255.0)
    static let orange = Color(red: 1.0, green: 0x8A / 255.0, blue: 0x1F / 255.0)

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                // The mascot, from the widget's WidgetAssets: 28 pt at most, so the Live Activity can draw it.
                Image("IslandMascot").resizable().scaledToFit().frame(width: 28, height: 28)
                HeldTitleText(title: state.title, lockedTitle: state.lockedTitle, font: .subheadline.weight(.semibold), color: Self.ink)
                Spacer()
                if let waiting = state.waitingLine {
                    Text(waiting).font(.caption).foregroundColor(Self.dim).lineLimit(1)
                }
            }
            HStack(alignment: .bottom) {
                VStack(alignment: .leading, spacing: 2) {
                    if let amount = state.amount {
                        HeldPrivateText(text: amount, font: .system(size: 30, weight: .bold, design: .rounded), color: Self.ink)
                    }
                    HeldPrivateText(text: state.summary, font: .footnote, color: Self.ink)
                    HeldPrivateText(text: state.reason, font: .caption, color: Self.dim)
                }
                Spacer()
                Text(timerInterval: Date()...max(Date(), state.expiresAt), countsDown: true)
                    .font(.system(size: 26, weight: .semibold, design: .monospaced))
                    // A plain colour: under a gradient the lock screen drew the timer once
                    // and it stood still (kiff/tafs#236, item 8). The island's moves; it's plain too.
                    .foregroundColor(Self.orange)
                    .multilineTextAlignment(.trailing)
            }
        }
        .padding(16)
    }
}
#endif
