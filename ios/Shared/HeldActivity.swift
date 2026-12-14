// Not on the Mac: Live Activities are unavailable to a Mac Catalyst build (docs/mac-app.md).
#if !targetEnvironment(macCatalyst)
import ActivityKit
import Foundation
import SwiftUI
import WidgetKit

/// The Live Activity for the held call that needs the owner first: on the lock
/// screen and in the Dynamic Island, with its countdown. Shared by the app and
/// its widget extension. Every word is the app's, in the person's language, carried here: the extension has none of its own.
///
/// It carries nothing private: no taf name, amount, payee or reason. A Live Activity shows on a locked phone, so what it
/// holds is what anyone holding the phone may read; the details stay in Needs you, behind the unlock
/// (`design/hold-you-cant-miss-mockup`, the iPhone pair).
struct HeldActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        /// `alert.needs_you`, which names no taf.
        var title: String
        /// `needs_you.more_need_you` for the others waiting besides this one, else nil.
        var waitingLine: String?
        /// KIFF's `expires_at` for the hold: the countdown, which the phone computes no rule from.
        var expiresAt: Date
        var taf: String? = nil
    }
}

/// The held call on the lock screen: the title, how many more wait, and the countdown to KIFF's `expires_at`. A tap opens
/// Needs you.
struct HeldLockScreenView: View {
    let state: HeldActivityAttributes.ContentState

    static let ink = Color(red: 0x1B / 255.0, green: 0x17 / 255.0, blue: 0x26 / 255.0)
    static let dim = Color(red: 0x8A / 255.0, green: 0x84 / 255.0, blue: 0x96 / 255.0)
    static let orange = Color(red: 1.0, green: 0x8A / 255.0, blue: 0x1F / 255.0)

    /// On iOS 18 and later, the car's dashboard draws the activity's small family (design/carplay-redesign-mockup, frame 5):
    /// the same content, no more. The car isn't a private screen (passengers, a parked or shared car), so it shows what the
    /// lock screen does: "Needs you" and the countdown, never a taf, a kind or an app.
    var body: some View {
        if #available(iOS 18.0, *) { HeldByFamily(view: self) } else { full }
    }

    /// The lock screen's own: the mascot, the title, how many more wait, and the countdown.
    var full: some View {
        HStack(alignment: .center, spacing: 10) {
            // The mascot, from the widget's WidgetAssets: 28 pt at most, so the Live Activity can draw it.
            Image("IslandMascot").resizable().scaledToFit().frame(width: 28, height: 28)
            VStack(alignment: .leading, spacing: 2) {
                Text(state.title).font(.subheadline.weight(.semibold)).foregroundColor(Self.ink).lineLimit(1)
                if let waiting = state.waitingLine {
                    Text(waiting).font(.caption).foregroundColor(Self.dim).lineLimit(1)
                }
            }
            Spacer()
            Text(timerInterval: Date()...max(Date(), state.expiresAt), countsDown: true)
                .font(.system(size: 26, weight: .semibold, design: .monospaced))
                // A plain colour: under a gradient the lock screen drew the timer once
                // and it stood still (kiff/tafs#236, item 8). The island's moves; it's plain too.
                .foregroundColor(Self.orange)
                .multilineTextAlignment(.trailing)
        }
        .padding(16)
    }

    /// The car's dashboard (the small family): the mascot, the title and the countdown, from the same fail-closed state.
    var small: some View {
        HStack(alignment: .center, spacing: 6) {
            Image("IslandMascot").resizable().scaledToFit().frame(width: 20, height: 20)
            VStack(alignment: .leading, spacing: 0) {
                Text(state.title + (state.taf ?? "")).font(.caption.weight(.semibold)).lineLimit(1)
                Text(timerInterval: Date()...max(Date(), state.expiresAt), countsDown: true)
                    .font(.system(.body, design: .monospaced).weight(.semibold))
                    .foregroundColor(Self.orange)
            }
        }
        .padding(8)
    }
}

/// The held activity by the family drawing it: the car's dashboard draws `small`, the rest `full`.
@available(iOS 18.0, *)
private struct HeldByFamily: View {
    @Environment(\.activityFamily) private var family
    let view: HeldLockScreenView
    var body: some View {
        if family == .small { view.full } else { view.small }
    }
}
#endif
