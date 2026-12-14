#if canImport(CarPlay) && !targetEnvironment(macCatalyst)
import ActivityKit
import AVFoundation
import CarPlay
import Combine
import UIKit
import UserNotifications

/// tafs in the car (docs/ios-app.md › CarPlay; design/carplay-mockup, the owner's answers of 13 Dec): two lists, Your tafs
/// and Needs you, and the call on tafs's own information screen (2b: what it's doing, Stop, Mute, End on the right). Tafs only,
/// never Coach, and never an approval: Needs you says the taf and the kind of what it asks, and to approve on the phone.
/// The car shows a taf's name, its state and that kind, never the taf's own words, an amount or a customer's name
/// (`CarLines`). A call needs the phone unlocked once since it connected to this car (the owner's "one unlock per drive").
@MainActor
final class CarScene: UIResponder, CPTemplateApplicationSceneDelegate {
    /// The app's model, set by `TafsApp` once its window's model is up. The car can connect first (the phone in a pocket),
    /// so a scene already connected fills its lists when it's set.
    static weak var model: AppModel? {
        didSet { NotificationCenter.default.post(name: modelSet, object: nil) }
    }
    static let modelSet = Notification.Name("CarScene.modelSet")
    private var modelWatch: NSObjectProtocol?

    private var interface: CPInterfaceController?
    /// Whether the phone has been unlocked since this car connected: protected data was available at the connect, or
    /// became available after it.
    private(set) var unlocked = false
    private var unlock: NSObjectProtocol?
    private var watching: Set<AnyCancellable> = []
    /// The call's screen while a car call runs: Apple's voice control screen (iOS 26.4 and later), else the information
    /// screen of before.
    private var callScreen: CPTemplate?
    /// The voice control screen's state now, so a call that doesn't change shape isn't switched again.
    private var shownCall: String?
    /// The holds already said on this drive (and those waiting when the car connected, which Needs you lists).
    private var seenHolds: Set<UUID> = []
    /// The holds the person asked to be reminded of after the drive (`CarNeedsYou`).
    private var remind: Set<UUID> = []
    private let speech = AVSpeechSynthesizer()

    func templateApplicationScene(_ scene: CPTemplateApplicationScene, didConnect interfaceController: CPInterfaceController) {
        interface = interfaceController
        unlocked = UIApplication.shared.isProtectedDataAvailable
        unlock = NotificationCenter.default.addObserver(
            forName: UIApplication.protectedDataDidBecomeAvailableNotification, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.unlocked = true }
        }
        interfaceController.setRootTemplate(tabs(), animated: false, completion: nil)
        seenHolds = Set(Self.model?.held.map(\.id) ?? [])
        remind = []
        if #available(iOS 16.1, *) { _ = Activity<HeldActivityAttributes>.activities.count }
        watch()
        modelWatch = NotificationCenter.default.addObserver(forName: Self.modelSet, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in
                guard let self, self.watching.isEmpty else { return }
                self.refresh()
                self.watch()
            }
        }
    }

    func templateApplicationScene(_ scene: CPTemplateApplicationScene,
                                  didDisconnectInterfaceController interfaceController: CPInterfaceController) {
        watching.removeAll()
        interface = nil
        callScreen = nil
        shownCall = nil
        unlocked = false
        if let unlock { NotificationCenter.default.removeObserver(unlock) }
        unlock = nil
        if let modelWatch { NotificationCenter.default.removeObserver(modelWatch) }
        modelWatch = nil
    }

    /// The lists follow the app's tafs and Needs you; the call's screen follows the call.
    private func watch() {
        guard let model = Self.model else { return }
        // `objectWillChange` fires before the change lands, so each is read on the next turn of the main queue.
        model.objectWillChange.receive(on: RunLoop.main).sink { [weak self] _ in self?.refresh() }.store(in: &watching)
        model.voice.objectWillChange.receive(on: RunLoop.main).sink { [weak self] _ in self?.follow(Self.model?.voice.call) }
            .store(in: &watching)
    }

    private func refresh() {
        guard let tabs = interface?.rootTemplate as? CPTabBarTemplate else { return }
        tabs.updateTemplates([yourTafs(), needsYou()])
        sayNewHold()
    }

    // MARK: A taf needs you, while driving (frame 3)

    /// A hold that came while driving: said once, on the car's screen and aloud, with "Remind me after the drive" and
    /// "Not now". Neither answers it: nothing is approved in the car. Not over a call, nor over another alert.
    private func sayNewHold() {
        guard let model = Self.model, let interface else { return }
        let step = CarNeedsYou.step(model.held, seen: seenHolds, free: model.voice.call == nil && interface.presentedTemplate == nil)
        seenHolds = step.seen
        guard let hold = step.say else { return }
        let taf = model.taf(hold.tafID)?.name ?? Words.Chat.yourTaf
        let line = Words.Car.approveOnPhone(taf: taf, kind: CarLines.kind(of: hold.proposed.action).words)
        let later = CPAlertAction(title: Words.Car.remindAfterDrive, style: .default) { [weak self] _ in
            Task { @MainActor in
                self?.remind.insert(hold.id)
                if let m = Self.model { await m.answer(hold, with: .refuse) }
                self?.dismissThenSayNext()
            }
        }
        let notNow = CPAlertAction(title: Words.Common.notNow, style: .cancel) { [weak self] _ in
            Task { @MainActor in self?.dismissThenSayNext() }
        }
        interface.presentTemplate(CPAlertTemplate(titleVariants: [line, Words.Alert.tafNeedsYou(taf: taf)], actions: [later, notNow]),
                                  animated: true, completion: nil)
        speech.speak(AVSpeechUtterance(string: line))
    }

    /// The alert goes, and the next hold waiting to be said, if any, is said.
    private func dismissThenSayNext() {
        interface?.dismissTemplate(animated: true) { [weak self] _, _ in
            Task { @MainActor in self?.sayNewHold() }
        }
    }

    /// At disconnect, a reminder on the phone for each hold the person asked about that is still held: to approve it on the
    /// phone, or, past its `expires_at`, that it expired. Its title names no taf, as the lock screen's activity.
    private func remindAfterDrive() {
        guard let model = Self.model, !remind.isEmpty else { return }
        let reminders = CarNeedsYou.reminders(picked: remind, held: model.held, now: Date())
        remind = []
        let lines = reminders.map { r -> (String, String) in
            let taf = model.taf(r.taf)?.name ?? Words.Chat.yourTaf
            return ("car-remind-" + r.hold.uuidString,
                    r.open ? Words.Car.approveOnPhone(taf: taf, kind: CarLines.kind(of: r.action).words) : Words.NeedsYou.expiredLine)
        }
        Task {
            for (id, body) in lines {
                let content = UNMutableNotificationContent()
                content.title = Words.Alert.needsYou
                content.body = body
                content.sound = .default
                try? await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: id, content: content, trigger: nil))
            }
        }
    }

    // MARK: The lists

    private func tabs() -> CPTabBarTemplate {
        CPTabBarTemplate(templates: [yourTafs(), needsYou()])
    }

    /// The first screen: the tafs talked to lately from this phone (`CarLately`), then the others, each with its state; a tap
    /// calls it. Pins stay on the watch (the owner's choice), so the car orders by the last calls.
    private func yourTafs() -> CPListTemplate {
        let tafs = Self.model?.tafs ?? []
        // The cloud ids read here, on the main actor, so the split itself touches no model.
        let ids = Dictionary(uniqueKeysWithValues: tafs.compactMap { taf in Self.model?.cloudTaf(for: taf.id).map { (taf.id, $0.id) } })
        let rows = CarLines.rows(tafs: tafs, cloudID: { ids[$0] }, lately: CarLately.list())
        let items: (([Taf]) -> [CPListItem]) = { tafs in
            tafs.map { taf in
                let item = CPListItem(text: taf.name, detailText: taf.state.label)
                item.accessoryType = .none
                item.handler = { [weak self] _, done in
                    Task { @MainActor in
                        await self?.call(taf)
                        done()
                    }
                }
                return item
            }
        }
        var sections: [CPListSection] = []
        // "Talked to lately" heads the tafs called last; the rest follow with no heading of their own.
        if !rows.lately.isEmpty {
            sections.append(CPListSection(items: items(rows.lately), header: Words.Car.talkedLately, sectionIndexTitle: nil))
        }
        if !rows.others.isEmpty { sections.append(CPListSection(items: items(rows.others))) }
        let template = CPListTemplate(title: Words.Car.yourTafs, sections: sections)
        template.tabImage = UIImage(systemName: "person.wave.2")
        return template
    }

    /// What waits, one row each: the taf and the kind of what it asks, never its words or amounts. A tap says to approve it on
    /// the phone; nothing is approved in the car.
    private func needsYou() -> CPListTemplate {
        let lines = Self.waiting(Self.model)
        let items: [CPListItem] = lines.map { line in
            let item = CPListItem(text: line.taf, detailText: line.kind)
            item.handler = { [weak self] _, done in
                Task { @MainActor in
                    self?.say(Words.Car.approveOnPhone(taf: line.taf, kind: line.kind))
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

    /// Needs you as the car may show it: each held call's taf and the kind of its action, soonest to lapse first.
    static func waiting(_ model: AppModel?) -> [(taf: String, kind: String)] {
        guard let model else { return [] }
        return model.held.sorted { $0.expiresAt < $1.expiresAt }.map {
            (model.taf($0.tafID)?.name ?? Words.Chat.yourTaf, CarLines.kind(of: $0.proposed.action).words)
        }
    }

    private func say(_ line: String) {
        let ok = CPAlertAction(title: Words.Common.ok, style: .default) { [weak self] _ in
            Task { @MainActor in self?.interface?.dismissTemplate(animated: true, completion: nil) }
        }
        interface?.presentTemplate(CPAlertTemplate(titleVariants: [line], actions: [ok]), animated: true, completion: nil)
    }

    // MARK: The call

    /// A tap on a taf: with the phone not unlocked on this drive, the car says so and asks for nothing. Otherwise the call
    /// starts as Talk does, with the car's mark, and tafs cloud refuses it too without the unlock (`car_locked`).
    private func call(_ taf: Taf) async {
        guard let model = Self.model else { return }
        guard let cloudID = model.cloudTaf(for: taf.id)?.id else { return say(Words.Car.cantTakeCalls) }
        guard unlocked else { return say(Words.Car.unlockOnce) }
        await model.voice.talk(cloudID: cloudID, name: taf.name, car: VoiceCar(unlocked: unlocked))
        // A tap that didn't start a call always says why in the car, never nothing: its error, or, when Talk's state
        // couldn't be read, that it didn't reach tafs cloud.
        guard model.voice.call == nil else { return }
        if let error = model.voice.error { return say(error) }
        guard let read = model.voice.read else { return say(Words.Error.offline) }
        // Talk off for the account, or consent A still to give on the phone (its sheet waits there): said here, in the car.
        if !read.on { return say(Words.Car.talkOff) }
        if model.voice.asking != nil { say(Words.Car.allowVoiceFirst) }
    }

    /// The call's screen. On iOS 26.4 and later, Apple's voice control screen (frames 1 and 2 of
    /// design/carplay-redesign-mockup, `CarCallScreen`): the mascot, the call's state and its two buttons. Before, the
    /// information screen (2b): Now (its state), Doing (the taf's state), and Stop, Mute and End, End on the right. It goes
    /// when the call is closed.
    private func follow(_ call: VoiceCalls.Call?) {
        guard let interface, let voice = Self.model?.voice, voice.car != nil else { return }
        guard let call else {
            if callScreen != nil { interface.popToRootTemplate(animated: true, completion: nil) }
            callScreen = nil
            shownCall = nil
            // A hold that came during the call is said now that the car is free.
            return
        }
        if #available(iOS 26.4, *) { return followVoice(call, voice: voice, interface: interface) }
        let doing = Self.model?.tafs.first { Self.model?.cloudTaf(for: $0.id)?.id == call.cloudID }?.state.label
        var items = [CPInformationItem(title: Words.Car.now, detail: voice.muted ? Words.Voice.Call.muted : call.state.stateWords)]
        if let doing { items.append(CPInformationItem(title: Words.Car.doing, detail: doing)) }
        items.append(CPInformationItem(title: nil, detail: Words.Car.sayStopSkip))
        items.append(CPInformationItem(title: nil, detail: Words.Car.sayBye))
        // In the car speech doesn't cut the voice off (road noise would), so Stop is the sure way to stop it mid-sentence,
        // as the phone's mascot is (`VoiceCalls.stop`, the relay's `stop`).
        let stop = CPTextButton(title: Words.Chat.stop, textStyle: .normal) { _ in
            Task { @MainActor in voice.stop() }
        }
        let mute = CPTextButton(title: voice.muted ? Words.Voice.Call.unmute : Words.Voice.Call.mute, textStyle: .normal) { _ in
            Task { @MainActor in voice.mute(!voice.muted) }
        }
        let end = CPTextButton(title: Words.Voice.Call.endCall, textStyle: .cancel) { _ in
            Task { @MainActor in voice.hangUp(); voice.close() }
        }
        if call.state.over {
            voice.close()
            return
        }
        if let callScreen = callScreen as? CPInformationTemplate {
            callScreen.items = items
            callScreen.actions = [stop, mute, end]
        } else {
            let screen = CPInformationTemplate(title: call.name, layout: .leading, items: items, actions: [stop, mute, end])
            callScreen = screen
            interface.pushTemplate(screen, animated: true, completion: nil)
        }
    }

    /// Frames 1 and 2 on Apple's voice control screen: each of `CarCallScreen.all` is a state, with its buttons. The template
    /// is made once per call, with every state, and switched to the call's own as it changes.
    @available(iOS 26.4, *)
    private func followVoice(_ call: VoiceCalls.Call, voice: VoiceCalls, interface: CPInterfaceController) {
        guard let id = CarCallScreen.shown(call.state, muted: voice.muted) else {
            voice.close()
            return
        }
        if let screen = callScreen as? CPVoiceControlTemplate {
            guard id != shownCall else { return }
            shownCall = id
            screen.activateVoiceControlState(withIdentifier: id)
            return
        }
        let states = CarCallScreen.all.map { shown -> CPVoiceControlState in
            // The iOS 12 initializer: the one with `backgroundImage` is iOS 27's, which Xcode 26 doesn't have.
            let state = CPVoiceControlState(identifier: shown.id, titleVariants: [shown.title], image: UIImage(named: shown.mascot),
                                            repeats: false)
            state.actionButtons = shown.buttons.prefix(CPVoiceControlState.maximumActionButtonCount).map { kind in
                let button = CPButton(image: UIImage(systemName: Self.symbol(kind)) ?? UIImage()) { _ in
                    Task { @MainActor in
                        switch kind {
                        case .mute: voice.mute(true)
                        case .unmute: voice.mute(false)
                        case .stop: voice.stop()
                        case .end: voice.hangUp(); voice.close()
                        }
                    }
                }
                button.title = CarCallScreen.title(kind)
                return button
            }
            return state
        }
        let screen = CPVoiceControlTemplate(voiceControlStates: states)
        callScreen = screen
        shownCall = id
        interface.pushTemplate(screen, animated: true, completion: nil)
        screen.activateVoiceControlState(withIdentifier: id)
    }

    /// The symbol on a voice control button, beside its words.
    static func symbol(_ button: CarCallScreen.Button) -> String {
        switch button {
        case .mute: return "mic.slash.fill"
        case .unmute: return "mic.fill"
        case .stop: return "stop.fill"
        case .end: return "phone.down.fill"
        }
    }
}
#endif
