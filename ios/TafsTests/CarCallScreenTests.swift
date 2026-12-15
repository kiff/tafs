import UIKit
import XCTest
@testable import Tafs

/// The car's call screen on Apple's voice control screen (design/carplay-redesign-mockup, frames 1 and 2): one state per shape,
/// the mascot, the call's own state words and at most two buttons; never the taf's words.
final class CarCallScreenTests: XCTestCase {
    private func call(_ phase: VoiceCallState.Phase, _ state: String = "") -> VoiceCallState { VoiceCallState(phase: phase, state: state) }

    func testEachMomentOfTheCallHasItsState() {
        XCTAssertEqual(CarCallScreen.shown(call(.connecting), muted: false), "connecting")
        XCTAssertEqual(CarCallScreen.shown(call(.open, "listening"), muted: false), "listening")
        XCTAssertEqual(CarCallScreen.shown(call(.open, "speaking"), muted: false), "speaking")
        XCTAssertEqual(CarCallScreen.shown(call(.open, "thinking"), muted: false), "thinking")
        XCTAssertEqual(CarCallScreen.shown(call(.open, "anything else"), muted: false), "thinking")
        // Muted while it listens or speaks: Unmute is the way back, whatever the call is doing.
        XCTAssertEqual(CarCallScreen.shown(call(.open, "speaking"), muted: true), "muted")
        // Over: the screen goes back to the lists.
        XCTAssertNil(CarCallScreen.shown(call(.ended), muted: false))
        XCTAssertNil(CarCallScreen.shown(call(.micRefused), muted: false))
    }

    func testListeningMutesAndEndsAndSpeakingStopsAndEnds() {
        let by = Dictionary(uniqueKeysWithValues: CarCallScreen.all.map { ($0.id, $0) })
        XCTAssertEqual(by.count, CarCallScreen.all.count, "one state per id")
        XCTAssertEqual(by["listening"]?.buttons, [.mute, .end])
        XCTAssertEqual(by["speaking"]?.buttons, [.stop, .end])
        XCTAssertEqual(by["muted"]?.buttons, [.unmute, .end])
        XCTAssertEqual(by["connecting"]?.buttons, [.end])
        // End is always there, on the right, and no state has more than the template's two.
        for shown in CarCallScreen.all {
            XCTAssertEqual(shown.buttons.last, .end, shown.id)
            XCTAssertLessThanOrEqual(shown.buttons.count, 2, shown.id)
            XCTAssertTrue(shown.mascot.hasPrefix("mascot-body-"), shown.id)
        }
        // Every state `shown` answers is one the template has.
        for state in ["listening", "speaking", "thinking", ""] {
            for muted in [false, true] {
                XCTAssertNotNil(CarCallScreen.shown(call(.open, state), muted: muted).flatMap { by[$0] })
            }
        }
        XCTAssertNotNil(by["connecting"])
    }

    func testTheWordsAreTheCallsOwn() {
        let by = Dictionary(uniqueKeysWithValues: CarCallScreen.all.map { ($0.id, $0.title) })
        XCTAssertEqual(by["listening"], Words.Voice.Call.listening)
        XCTAssertEqual(by["speaking"], Words.Voice.Call.speaking)
        XCTAssertEqual(by["thinking"], Words.Voice.Call.thinking)
        XCTAssertEqual(by["connecting"], Words.Voice.Call.connecting)
        XCTAssertEqual(by["muted"], Words.Voice.Call.muted)
        XCTAssertEqual(CarCallScreen.title(.mute), Words.Voice.Call.mute)
        XCTAssertEqual(CarCallScreen.title(.unmute), Words.Voice.Call.unmute)
        XCTAssertEqual(CarCallScreen.title(.stop), Words.Chat.stop)
        XCTAssertEqual(CarCallScreen.title(.end), Words.Voice.Call.endCall)
        // Each state's mascot is one of the app's own images.
        for shown in CarCallScreen.all { XCTAssertNotNil(UIImage(named: shown.mascot), shown.mascot) }
    }

    /// On iOS 26.4 and later the car's call is the voice control screen, made once per call with every state and switched
    /// between; before, the information screen of before.
    func testTheCarSwitchesTheVoiceControlScreensState() throws {
        let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let scene = try String(contentsOf: repo.appendingPathComponent("ios/Tafs/CarPlay/CarScene.swift"), encoding: .utf8)
        XCTAssertTrue(scene.contains("if #available(iOS 26.4, *) { return followVoice(call, voice: voice, interface: interface) }"))
        XCTAssertTrue(scene.contains("let screen = CPVoiceControlTemplate(voiceControlStates: states)"))
        XCTAssertTrue(scene.contains("screen.activateVoiceControlState(withIdentifier: id)"))
        XCTAssertTrue(scene.contains("state.actionButtons = shown.buttons.prefix(CPVoiceControlState.maximumActionButtonCount)"))
    }
}
