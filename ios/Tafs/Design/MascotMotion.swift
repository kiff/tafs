import SwiftUI

/// How the apps move the mascot, as tafs cloud serves it on Home (`look.mascot_motion`): `simple` (each state's still moved
/// by the app's own animation code, the default), `rich` (the video loops, on top of simple) or `still`. Anything else, or
/// nothing, is `simple`. The device's Reduce Motion is always `still`, whatever this says (`shown(reduceMotion:)`).
enum MascotMotion: String, Equatable, Sendable {
    case simple, rich, still

    init(served: String?) {
        let value = served?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? ""
        self = MascotMotion(rawValue: value) ?? .simple
    }

    /// What's drawn: `still` under Reduce Motion. `rich` isn't built in this app yet, so it moves as `simple`, its floor.
    func shown(reduceMotion: Bool) -> MascotMotion {
        if reduceMotion { return .still }
        return self == .still ? .still : .simple
    }
}

/// The mascot's states, each its own still: what a taf is doing, or the call.
enum MascotState: String, CaseIterable, Sendable {
    case idle, calling, working, needsYou = "needs-you", success
}

/// `simple`'s timing, the values every app shares (to be read from a shared vector, `vectors/mascot-motion.json`, once it's
/// in the repo). Only one picture's position, scale and opacity move, on the system's compositor.
enum MascotTiming {
    /// Float: up and down by `floatPoints(size)`, one cycle every 4 s; Idle settles to its still after three.
    static let floatPeriod: Double = 4.0
    static let idleSettleLoops = 3
    /// Breathe: up to 3 % larger, in step with the float.
    static let breatheScale: CGFloat = 1.03
    /// Calling: two rings from 0.9 to 1.25 of the mascot, fading from 0.55 to nothing, 1.6 s each, 0.8 s apart.
    static let ringFrom: CGFloat = 0.9, ringTo: CGFloat = 1.25, ringOpacity = 0.55, ringPeriod = 1.6, ringStagger = 0.8
    static let ringColor = Color(red: 0x41 / 255, green: 0xE0 / 255, blue: 0xFF / 255)
    /// Working: six dots turning once every 2.4 s, on a circle 0.52 × the mascot's width.
    static let dots = 6, dotsTurn = 2.4, dotsRadius: CGFloat = 0.52
    static let dotColor = Color(red: 0xB9 / 255, green: 0x8C / 255, blue: 0xFF / 255)
    /// Needs you: an amber glow breathing from 0.25 to 0.5 every 3 s.
    static let glowFrom = 0.25, glowTo = 0.5, glowPeriod = 3.0
    static let glowColor = Color(red: 1, green: 0xB3 / 255, blue: 0x47 / 255)
    /// Success: one bounce up and back, 0.7 s.
    static let bounceDuration = 0.7

    /// The float's height for a mascot `size` points wide: 3 at 56, 8 at 220, in between in proportion.
    static func floatPoints(_ size: CGFloat) -> CGFloat { 3 + (size - 56) * (8 - 3) / (220 - 56) }
    /// The bounce's height: 14 at 220, in proportion.
    static func bouncePoints(_ size: CGFloat) -> CGFloat { 14 * size / 220 }
    /// A dot's size: 6 at 220, in proportion, never under 2.
    static func dotPoints(_ size: CGFloat) -> CGFloat { max(2, 6 * size / 220) }
}

/// One mascot, `size` points wide, in a state, moved as `motion` says. It moves only while it's on screen and the app is
/// active, and Idle rests on its still after three floats; the taf list, notifications and widgets draw it with
/// `motion: .still`, so at most one moves at a time.
struct MascotView: View {
    let state: MascotState
    var size: CGFloat = 56
    var motion: MascotMotion = .simple
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @State private var onScreen = false
    @State private var settled = false
    @State private var phase = false
    @State private var bounced = false
    @State private var ringOut = false
    @State private var dotsTurned = false

    private var moving: Bool {
        motion.shown(reduceMotion: reduceMotion) == .simple && onScreen && scenePhase == .active
            && !(state == .idle && settled) && state != .success
    }

    var body: some View {
        ZStack {
            if moving, state == .calling { rings }
            if moving, state == .needsYou {
                Circle().fill(MascotTiming.glowColor).opacity(phase ? MascotTiming.glowTo : MascotTiming.glowFrom)
                    .blur(radius: size * 0.12).frame(width: size * 1.1, height: size * 1.1)
            }
            if moving, state == .working { dots }
            picture
                .offset(y: offsetY)
                .scaleEffect(moving && phase ? MascotTiming.breatheScale : 1)
        }
        .frame(width: size, height: size)
        .animation(moving ? .easeInOut(duration: MascotTiming.floatPeriod / 2).repeatForever(autoreverses: true) : .default, value: phase)
        .onAppear { onScreen = true; start() }
        .onDisappear { onScreen = false; phase = false; ringOut = false; dotsTurned = false }
        .onChange(of: state) { _ in settled = false; bounced = false; start() }
        .onChange(of: scenePhase) { _ in start() }
        .accessibilityHidden(true)
    }

    private var picture: some View {
        Image("mascot-\(state.rawValue)", bundle: nil).resizable().scaledToFit()
    }

    private var offsetY: CGFloat {
        if state == .success { return bounced ? 0 : -MascotTiming.bouncePoints(size) }
        return moving && phase ? -MascotTiming.floatPoints(size) : 0
    }

    /// Two rings, each growing and fading on its own repeating animation, the second half a cycle behind: no per-frame
    /// drawing, the compositor runs them.
    private var rings: some View {
        ZStack {
            ForEach(0..<2, id: \.self) { i in
                Circle().stroke(MascotTiming.ringColor, lineWidth: max(1, size / 60))
                    .scaleEffect(ringOut ? MascotTiming.ringTo : MascotTiming.ringFrom)
                    .opacity(ringOut ? 0 : MascotTiming.ringOpacity)
                    .animation(.linear(duration: MascotTiming.ringPeriod).repeatForever(autoreverses: false)
                        .delay(Double(i) * MascotTiming.ringStagger), value: ringOut)
            }
        }
    }

    /// Six dots on a circle, the whole ring turning on one repeating animation.
    private var dots: some View {
        ZStack {
            ForEach(0..<MascotTiming.dots, id: \.self) { i in
                Circle().fill(MascotTiming.dotColor).frame(width: MascotTiming.dotPoints(size), height: MascotTiming.dotPoints(size))
                    .offset(y: -size * MascotTiming.dotsRadius)
                    .rotationEffect(.degrees(360 * Double(i) / Double(MascotTiming.dots)))
            }
        }
        .rotationEffect(.degrees(dotsTurned ? 360 : 0))
        .animation(.linear(duration: MascotTiming.dotsTurn).repeatForever(autoreverses: false), value: dotsTurned)
    }

    /// Starts the motion the state asks for: the float and breathing, Idle's settling after three floats, Success's bounce.
    private func start() {
        guard onScreen else { return }
        if state == .success {
            bounced = false
            withAnimation(.interpolatingSpring(stiffness: 260, damping: 12).delay(0.05)) { bounced = true }
            return
        }
        guard moving else { phase = false; ringOut = false; dotsTurned = false; return }
        phase = true
        ringOut = state == .calling
        dotsTurned = state == .working
        if state == .idle {
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: UInt64(MascotTiming.floatPeriod * Double(MascotTiming.idleSettleLoops) * 1_000_000_000))
                if state == .idle { settled = true; phase = false }
            }
        }
    }
}
