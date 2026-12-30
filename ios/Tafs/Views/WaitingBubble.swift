import SwiftUI

/// A message written with no internet, in its chat until it goes (design/no-internet-mockup): the person's own bubble with a
/// dashed edge, "Waiting to send" under it, and Don't send, which gives its words back to the box. Held in memory only.
struct WaitingBubble: View {
    /// Its words, as written.
    let text: String
    let dontSend: () -> Void

    var body: some View {
        VStack(alignment: .trailing, spacing: 6) {
            ChatBubble(message: TafsCloud.ChatMessage(at: Date(), from: .owner, text: text, session: "waiting"), taf: nil)
                .overlay(RoundedRectangle(cornerRadius: 18).strokeBorder(Theme.dim, style: StrokeStyle(lineWidth: 1, dash: [4, 3])))
                .opacity(0.8)
            HStack(spacing: 12) {
                Text(Words.Chat.Queued.waiting).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.dim)
                Button(Words.Chat.Queued.dontSend, action: dontSend)
                    .scaledFont(13, relativeTo: .footnote)
                    .accessibilityIdentifier("waiting.dont-send")
            }
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("chat.waiting")
    }
}

/// The one quiet line above a chat's box with no internet: what's written waits, and once something does, that it goes by
/// itself. Nil with the internet.
enum OfflineLine {
    static func words(offline: Bool, waiting: Int) -> String? {
        guard offline else { return nil }
        return waiting > 0 ? Words.Chat.Offline.waiting : Words.Chat.Offline.line
    }
}
