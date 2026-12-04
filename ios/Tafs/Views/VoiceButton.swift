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
            keepForCoach: { [weak model] words in model?.keepForCoach(words) },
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
        Button(action: toggle) { icon }
            .accessibilityIdentifier("chat-voice")
            .accessibilityLabel(label)
            .accessibilityValue(status)
            .onChange(of: liveText, perform: replyGrew)
            .onChange(of: replyDone, perform: replyEnded)
            .onDisappear(perform: leave)
    }

    // Each part on its own, so the body stays one plain chain (the compiler timed out type-checking it whole).

    private var off: Bool { voice.shown == .off }

    private var icon: some View {
        Image(systemName: off ? "headphones" : "headphones.circle.fill")
            .scaledFont(18, weight: .semibold)
            // The brand is a gradient, not a colour: both sides as a shape style.
            .foregroundStyle(off ? AnyShapeStyle(Theme.soft) : AnyShapeStyle(Theme.brand))
            .frame(width: 40, height: 40)
    }

    private var label: String { off ? Words.VoiceMode.start(taf: name) : Words.VoiceMode.stop }

    /// The taf's reply as it streams, while there is one.
    private var liveText: String? {
        model.chatState(tafID).live?.text
    }

    /// No reply is streaming: the last one has ended.
    private var replyDone: Bool { liveText == nil }

    /// The taf's last message in the thread: the reply that just ended.
    private var lastTafText: String? {
        let messages: [TafsCloud.ChatMessage] = model.chats[tafID] ?? []
        let last: TafsCloud.ChatMessage? = messages.last { (m: TafsCloud.ChatMessage) -> Bool in m.from == .taf }
        return last?.text
    }

    private func toggle() { Task { await voice.toggle() } }

    private func replyGrew(_ text: String?) {
        if let text { voice.reply(text, ended: false) }
    }

    private func replyEnded(_ ended: Bool) {
        guard ended, let text = lastTafText else { return }
        voice.reply(text, ended: true)
    }

    private func leave() {
        if !off { toggle() }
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
