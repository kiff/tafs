import SwiftUI

/// The headphones button in a taf's chat: voice mode on or off (docs/ios-app.md › Voice mode). Shown only while
/// `VoiceMode.on`. The reply it speaks is the chat's own, as the thread shows it; what it sends is the chat's normal
/// message, once read back and confirmed.
struct VoiceButton: View {
    @EnvironmentObject private var model: AppModel
    @StateObject private var voice: VoiceMode
    let tafID: UUID
    let name: String

    init(tafID: UUID, name: String, model: AppModel) {
        self.tafID = tafID
        self.name = name
        _voice = StateObject(wrappedValue: VoiceMode(
            tafName: name, language: model.dictation.language,
            send: { [weak model] words in await model?.submitSpoken(words, to: tafID) ?? .failed },
            // Words only Coach can act on wait in Coach's box, unsent: they never send themselves.
            keepForCoach: { [weak model] words in model?.setupDraft = words },
            // Needs you, read aloud: each held call's taf and what it asks, the amount taken out as the watch does it,
            // soonest to lapse first.
            needsYou: { [weak model] in
                guard let model else { return [] }
                return model.held.sorted { $0.expiresAt < $1.expiresAt }.map {
                    VoiceTurn.Call(id: $0.id.uuidString, taf: model.taf($0.tafID)?.name ?? Words.Chat.yourTaf,
                                   asks: WatchRelay.withoutAmount($0.proposed.summary, amount: $0.proposed.amount),
                                   lapses: $0.expiresAt)
                }
            },
            remind: { await VoiceMode.remindLater($0) }))
    }

    var body: some View {
        Button { Task { await voice.toggle() } } label: {
            Image(systemName: voice.shown == .off ? "headphones" : "headphones.circle.fill")
                .scaledFont(18, weight: .semibold)
                .foregroundColor(voice.shown == .off ? Theme.soft : Theme.brand)
                .frame(width: 40, height: 40)
        }
        .accessibilityIdentifier("chat-voice")
        .accessibilityLabel(voice.shown == .off ? Words.VoiceMode.start(taf: name) : Words.VoiceMode.stop)
        .accessibilityValue(status)
        .onChange(of: model.chatState(tafID).live?.text) { text in
            if let text { voice.reply(text, ended: false) }
        }
        .onChange(of: model.chatState(tafID).live == nil) { ended in
            guard ended, let last = model.chats[tafID]?.last(where: { $0.from == .taf }) else { return }
            voice.reply(last.text, ended: true)
        }
        .onDisappear { if voice.shown != .off { Task { await voice.toggle() } } }
    }

    private var status: String {
        switch voice.shown {
        case .off: return ""
        case .listening, .confirming: return Words.VoiceMode.listening
        case .thinking: return Words.VoiceMode.thinking
        case .speaking: return Words.VoiceMode.speaking
        }
    }
}
