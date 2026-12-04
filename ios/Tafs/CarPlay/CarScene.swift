import CarPlay
import Combine
import UIKit

/// tafs in the car (docs/ios-app.md › CarPlay): three lists (Needs you, Your tafs, Ask a taf) and Apple's voice screen,
/// behind `VoiceMode.on`. Tafs only, never Coach, and never a Card approval. The car shows and says a taf's name, its state
/// and the kind of what a call asks ("a refund"), never the taf's own words, an amount or a customer's name
/// (`CarLines`). Sending a message by voice needs the phone to have been unlocked since it connected to this car.
@MainActor
final class CarScene: UIResponder, CPTemplateApplicationSceneDelegate {
    /// The app's model, set by `TafsApp` as `PushDelegate`'s callbacks are.
    static weak var model: AppModel?

    private var interface: CPInterfaceController?
    private var voice: VoiceMode?
    private var watching: AnyCancellable?
    /// Whether the phone has been unlocked since this car connected.
    private var unlocked = false
    private var unlock: NSObjectProtocol?

    func templateApplicationScene(_ scene: CPTemplateApplicationScene, didConnect interfaceController: CPInterfaceController) {
        interface = interfaceController
        unlocked = UIApplication.shared.isProtectedDataAvailable
        unlock = NotificationCenter.default.addObserver(
            forName: UIApplication.protectedDataDidBecomeAvailableNotification, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.unlocked = true }
        }
        guard VoiceMode.on else {
            interfaceController.setRootTemplate(CPListTemplate(title: Words.Car.yourTafs, sections: []), animated: false, completion: nil)
            return
        }
        interfaceController.setRootTemplate(tabs(), animated: false, completion: nil)
    }

    func templateApplicationScene(_ scene: CPTemplateApplicationScene,
                                  didDisconnectInterfaceController interfaceController: CPInterfaceController) {
        endVoice()
        interface = nil
        unlocked = false
        if let unlock { NotificationCenter.default.removeObserver(unlock) }
        unlock = nil
    }

    // MARK: The lists

    private func tabs() -> CPTabBarTemplate {
        CPTabBarTemplate(templates: [needsYou(), yourTafs(), askATaf()])
    }

    /// Each held call as its taf and the kind of what it asks; a tap reads it aloud, and only "hold it" or "remind me
    /// later" act on it (`VoiceTurn`).
    private func needsYou() -> CPListTemplate {
        let calls = carCalls()
        let items: [CPListItem] = calls.map { call in
            let item = CPListItem(text: call.taf, detailText: call.asks)
            item.handler = { [weak self] _, done in
                Task { @MainActor in
                    await self?.read([call])
                    done()
                }
            }
            return item
        }
        let template = CPListTemplate(title: Words.Car.needsYou, sections: [CPListSection(items: items)])
        template.emptyViewTitleVariants = [Words.Car.nothingWaits]
        template.tabImage = UIImage(systemName: "exclamationmark.bubble")
        return template
    }

    /// Each taf and its state, as Your tafs says it.
    private func yourTafs() -> CPListTemplate {
        let items: [CPListItem] = (Self.model?.tafs ?? []).map { CPListItem(text: $0.name, detailText: $0.state.label) }
        let template = CPListTemplate(title: Words.Car.yourTafs, sections: [CPListSection(items: items)])
        template.tabImage = UIImage(systemName: "list.bullet")
        return template
    }

    /// Pick a taf, then Apple's voice screen: talk to that taf as voice mode does.
    private func askATaf() -> CPListTemplate {
        let items: [CPListItem] = (Self.model?.tafs ?? []).map { taf in
            let item = CPListItem(text: taf.name, detailText: nil)
            item.handler = { [weak self] _, done in
                Task { @MainActor in
                    await self?.ask(taf)
                    done()
                }
            }
            return item
        }
        let template = CPListTemplate(title: Words.Car.askATaf, sections: [CPListSection(items: items)])
        template.tabImage = UIImage(systemName: "waveform")
        return template
    }

    /// Needs you's calls as the car may say them: the taf and the kind of what it asks, from the action alone.
    private func carCalls() -> [VoiceTurn.Call] {
        guard let model = Self.model else { return [] }
        return model.held.sorted { $0.expiresAt < $1.expiresAt }.map {
            VoiceTurn.Call(id: $0.id.uuidString, taf: model.taf($0.tafID)?.name ?? Words.Chat.yourTaf,
                           asks: Words.Car.kind(CarLines.kind(of: $0.proposed.action)), lapses: $0.expiresAt)
        }
    }

    // MARK: The voice

    private func read(_ calls: [VoiceTurn.Call]) async {
        guard let voice = await startVoice(for: nil) else { return }
        voice.read(calls)
    }

    private func ask(_ taf: Taf) async {
        let states = VoiceScreen.allCases.map {
            CPVoiceControlState(identifier: $0.rawValue, titleVariants: [$0.words], image: nil, repeats: true)
        }
        let screen = CPVoiceControlTemplate(voiceControlStates: states)
        interface?.pushTemplate(screen, animated: true, completion: nil)
        guard let voice = await startVoice(for: taf) else { return }
        watching = voice.$shown.sink { [weak screen] shown in
            guard let state = VoiceScreen(shown) else { return }
            screen?.activateVoiceControlState(withIdentifier: state.rawValue)
        }
    }

    /// Voice mode in the car, for one taf's chat (or none, to read Needs you). Its send is the chat's spoken message, and
    /// only once the phone has been unlocked since this car connected.
    private func startVoice(for taf: Taf?) async -> VoiceMode? {
        endVoice()
        guard let model = Self.model else { return nil }
        let tafID = taf?.id
        let voice = VoiceMode(
            tafName: taf?.name ?? Words.Chat.yourTaf, language: model.dictation.language, place: .car,
            send: { [weak self, weak model] words in
                guard let self, self.unlocked else { return .locked }
                guard let model, let tafID else { return .failed }
                return await model.submitSpoken(words, to: tafID)
            },
            // Coach is never reached by voice: its words wait in Coach's box on the phone, unsent.
            keepForCoach: { [weak model] words in model?.keepForCoach(words) },
            needsYou: { [weak self] in self?.carCalls() ?? [] },
            remind: { await VoiceMode.remindLater($0) })
        self.voice = voice
        await voice.toggle()
        return voice
    }

    private func endVoice() {
        watching = nil
        guard let voice else { return }
        self.voice = nil
        if voice.shown != .off { Task { await voice.toggle() } }
    }
}

/// Apple's voice screen's states, as voice mode shows them.
private enum VoiceScreen: String, CaseIterable {
    case listening, thinking, speaking

    init?(_ shown: VoiceMode.Shown) {
        switch shown {
        case .listening, .confirming: self = .listening
        case .thinking: self = .thinking
        case .speaking: self = .speaking
        case .off: return nil
        }
    }

    var words: String {
        switch self {
        case .listening: return Words.VoiceMode.listening
        case .thinking: return Words.VoiceMode.thinking
        case .speaking: return Words.VoiceMode.speaking
        }
    }
}

extension Words.Car {
    /// The kind of what a held call asks, as the car says it.
    static func kind(_ kind: CarLines.Kind) -> String {
        switch kind {
        case .refund: return kindRefund
        case .payment: return kindPayment
        case .reply: return kindReply
        case .shipment: return kindShipment
        case .access: return kindAccess
        case .cancellation: return kindCancellation
        case .change: return kindChange
        case .request: return kindRequest
        }
    }
}
