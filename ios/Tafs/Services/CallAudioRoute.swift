import AVFoundation
import AVKit
import SwiftUI
import UIKit

/// Where a call's voice plays, for the call screen's Audio button (`design/call-stays-alive-mockup`): the output's own name
/// and an icon for its kind, as the system gives them, and whether a tap opens the system's output list (headphones, a car,
/// AirPlay near, or an iPad, which has no earpiece) or switches the iPhone's earpiece and speaker.
@MainActor
final class CallAudioRoute: ObservableObject {
    /// The output's name, in the person's language (the system's: "Speaker", "iPhone", "AirPods Pro").
    @Published private(set) var name = ""
    @Published private(set) var symbol = "speaker.wave.2.fill"
    /// Another output can be picked: a tap opens the system's list.
    @Published private(set) var others = false
    /// An iPad with only its own speaker: nothing to pick and no earpiece to switch to, so a tap says so (`only_output`).
    @Published private(set) var alone = false
    private let detector = AVRouteDetector()
    /// Set once in `init` and read once in `deinit`, never at the same time: the deinit reads it outside the main actor.
    nonisolated(unsafe) private var observers: [NSObjectProtocol] = []

    init() {
        detector.isRouteDetectionEnabled = true
        read()
        let center = NotificationCenter.default
        observers.append(center.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.read() }
        })
        observers.append(center.addObserver(forName: .AVRouteDetectorMultipleRoutesDetectedDidChange, object: detector, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.read() }
        })
    }

    deinit { observers.forEach { NotificationCenter.default.removeObserver($0) } }

    func read() {
        let output = AVAudioSession.sharedInstance().currentRoute.outputs.first
        name = output?.portName ?? ""
        symbol = Self.symbol(for: output?.portType)
        let pad = UIDevice.current.userInterfaceIdiom == .pad
        others = Self.picks(multiple: detector.multipleRoutesDetected, output: output?.portType, pad: pad)
        alone = pad && !others
    }

    /// The icon for an output's kind: the earpiece as the phone, headphones of every kind, a car, AirPlay, a wired speaker,
    /// and the loudspeaker for the rest.
    nonisolated static func symbol(for port: AVAudioSession.Port?) -> String {
        switch port {
        case .builtInReceiver?: return "iphone"
        case .headphones?, .bluetoothA2DP?, .bluetoothHFP?, .bluetoothLE?: return "headphones"
        case .carAudio?: return "car.fill"
        case .airPlay?: return "airplayaudio"
        case .HDMI?, .lineOut?, .usbAudio?: return "hifispeaker.fill"
        default: return "speaker.wave.2.fill"
        }
    }

    /// Whether a tap opens the system's list: another output is near or in use. Otherwise an iPhone's tap switches earpiece
    /// and speaker, like a phone call, and an iPad's says its speaker is the only output for now: the system's list would
    /// show only that, under "Not Playing" (the owner's iPad, 13 Dec).
    nonisolated static func picks(multiple: Bool, output: AVAudioSession.Port?, pad: Bool) -> Bool {
        if multiple { return true }
        return !(output == nil || output == .builtInSpeaker || output == .builtInReceiver)
    }

    /// With nothing else to play on: the earpiece, or the loudspeaker. The call starts in `.videoChat`, which plays on the
    /// speaker by itself (Apple's documentation: the mode sets `.defaultToSpeaker`), so the earpiece is the voice-call mode,
    /// `.voiceChat`, with the same echo cancelling and no `.defaultToSpeaker`; the speaker is `.videoChat` again. The engine
    /// starts again after the change (`PhoneVoiceAudio.resume`).
    func toggleSpeaker() {
        let session = AVAudioSession.sharedInstance()
        let onSpeaker = session.currentRoute.outputs.first?.portType == .builtInSpeaker
        if onSpeaker {
            try? session.setCategory(.playAndRecord, mode: .voiceChat, options: Self.earpieceOptions)
        } else {
            try? session.setCategory(.playAndRecord, mode: .videoChat, options: [.defaultToSpeaker, .allowBluetooth])
        }
        read()
    }

    /// The earpiece's options: Bluetooth kept, `.defaultToSpeaker` off.
    nonisolated static let earpieceOptions: AVAudioSession.CategoryOptions = [.allowBluetooth]
}

/// The system's output list, opened by its own button laid over the Audio button: the picker is the system's, never drawn by
/// the app, and named for VoiceOver as the output in use.
struct CallRoutePicker: UIViewRepresentable {
    let label: String

    func makeUIView(context: Context) -> AVRoutePickerView {
        let picker = AVRoutePickerView()
        picker.tintColor = .clear
        picker.activeTintColor = .clear
        picker.prioritizesVideoDevices = false
        return picker
    }

    func updateUIView(_ picker: AVRoutePickerView, context: Context) {
        picker.accessibilityLabel = label
    }
}
