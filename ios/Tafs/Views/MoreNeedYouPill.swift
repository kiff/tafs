import SwiftUI

/// After an approval went back to the chat that asked: "2 more need you", once, at the chat's top. A tap opens Needs you;
/// it goes when tapped or when the chat closes (design/approve-back-to-chat-mockup, frame 3).
struct MoreNeedYouPill: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        if let more = model.moreNeedYou, more > 0 {
            Button {
                model.moreNeedYou = nil
                model.requestedTab = .needsYou
            } label: {
                Text(Words.NeedsYou.moreNeedYou(count: more))
                    .scaledFont(13, weight: .semibold).foregroundColor(Theme.ink)
                    .padding(.horizontal, 12).padding(.vertical, 6)
                    .background(Capsule().fill(Theme.panel))
                    .overlay(Capsule().stroke(Theme.amber.opacity(0.5)))
            }
            .buttonStyle(.plain)
            .padding(.top, 6)
            .accessibilityIdentifier("chat.moreNeedYou")
            .onDisappear { model.moreNeedYou = nil }
        }
    }
}
