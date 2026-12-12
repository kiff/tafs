import SwiftUI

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
    static let dotColor = Color(red: 0x45 / 255, green: 0xD9 / 255, blue: 0x8C / 255)
    /// Needs you: an amber glow breathing from 0.25 to 0.5 every 3 s.
    static let glowFrom = 0.25, glowTo = 0.5, glowPeriod = 3.0
    static let glowColor = Color(red: 1, green: 0xB3 / 255, blue: 0x47 / 255)
    /// Success: one bounce up and back, 0.7 s.
    static let bounceDuration = 0.7

    /// The drawn face in each frame: 46 points in the 56-point button, 200 in the 220-point call. Every size below is by the
    /// drawn face, not the frame.
    static let buttonFrame: CGFloat = 56, buttonFace: CGFloat = 46, callFrame: CGFloat = 220, callFace: CGFloat = 200

    /// The float's height for a face `drawn` points wide: 3 at 46, 8 at 200, in proportion between.
    /// Below 46 it's in proportion to 3 at 46, and above 200 to 8 at 200.
    static func floatPoints(_ drawn: CGFloat) -> CGFloat {
        if drawn < buttonFace { return 3 * drawn / buttonFace }
        if drawn > callFace { return 8 * drawn / callFace }
        return 3 + (drawn - buttonFace) * (8 - 3) / (callFace - buttonFace)
    }
    /// The bounce's height: 14 at the call's 200-point face, in proportion.
    static func bouncePoints(_ drawn: CGFloat) -> CGFloat { 14 * drawn / callFace }
    /// A dot's size: 6 at the call's face, in proportion, never under 2.
    static func dotPoints(_ drawn: CGFloat) -> CGFloat { max(2, 6 * drawn / callFace) }
}

/// The body's own motion (`vectors/mascot-motion.json` `body`, `scripts/mascot_body.py`): each state's body still is moved,
/// scaled and turned about its pivot, as a function of the time since the state began, at the screen's own rate. It
/// replaces the float, the breathing and Success's bounce; the rings, dots and glow stay around it.
enum MascotBody {
    struct Pose: Equatable { var dx = 0.0, dy = 0.0, sx = 1.0, sy = 1.0, rot = 0.0 }
    /// The drawings' own width, in which the amplitudes were set.
    static let units = 1024.0
    /// Idle plays three 3.2 s breaths, ending at rest; Success plays its 2 s loop once. Both then show their still.
    static let idleEnds = 9.6, successEnds = 2.0
    /// Each state's pivot, the bottom centre of its body, as fractions of the still's width and height.
    static func pivot(_ state: MascotState) -> UnitPoint {
        switch state {
        case .idle: return UnitPoint(x: 478 / units, y: 857 / units)
        case .calling: return UnitPoint(x: 461 / units, y: 857 / units)
        case .working: return UnitPoint(x: 461 / units, y: 858 / units)
        case .needsYou: return UnitPoint(x: 511 / units, y: 857 / units)
        case .success: return UnitPoint(x: 511 / units, y: 933 / units)
        }
    }

    private static func bump(_ q: Double) -> Double { sin(q * .pi) }

    /// The state's pose `s` seconds after it began: [dx, dy] as fractions of the drawn width (y down), [sx, sy] and `rot`
    /// (radians, clockwise) about the pivot. The same five functions as the reference, number for number.
    static func pose(_ state: MascotState, _ s: Double) -> Pose {
        switch state {
        case .idle:
            let b = sin(s * 2 * .pi / 3.2)
            return Pose(dx: 0, dy: -8 * (1 - cos(s * 2 * .pi / 3.2)) / units, sx: 1 + 0.015 * b, sy: 1 - 0.015 * b,
                        rot: 0.02 * sin(s * 2 * .pi / 6.4))
        case .calling:
            let h = bump(s.truncatingRemainder(dividingBy: 1.2) / 1.2)
            return Pose(dx: 0, dy: -26 * h / units, sx: 1 - 0.03 * h, sy: 1 + 0.03 * h, rot: 0.05 * sin(s * 2 * .pi / 2.4))
        case .working:
            let w = sin(s * 2 * .pi / 0.7)
            return Pose(dx: 8 * w / units, dy: 0, sx: 1, sy: 1, rot: 0.07 * w)
        case .needsYou:
            let p = s.truncatingRemainder(dividingBy: 1.6) / 1.6
            var pose = Pose()
            if p < 0.12 { let k = bump(p / 0.12); pose.sx = 1 + 0.06 * k; pose.sy = 1 - 0.06 * k }
            else if p < 0.5 { let k = bump((p - 0.12) / 0.38); pose.dy = -60 * k / units; pose.sx = 1 - 0.03 * k; pose.sy = 1 + 0.03 * k }
            else if p < 0.6 { let k = bump((p - 0.5) / 0.1); pose.sx = 1 + 0.05 * k; pose.sy = 1 - 0.05 * k }
            return pose
        case .success:
            let p = s.truncatingRemainder(dividingBy: 2) / 2
            var pose = Pose()
            if p < 0.1 { let k = bump(p / 0.1); pose.sx = 1 + 0.08 * k; pose.sy = 1 - 0.08 * k }
            else if p < 0.55 {
                let q = (p - 0.1) / 0.45, k = bump(q)
                pose.dy = -120 * k / units; pose.sx = 1 - 0.05 * k; pose.sy = 1 + 0.05 * k; pose.rot = 0.12 * sin(q * 2 * .pi)
            } else if p < 0.68 { let k = bump((p - 0.55) / 0.13); pose.sx = 1 + 0.1 * k; pose.sy = 1 - 0.1 * k }
            return pose
        }
    }

    /// Whether the body still moves `s` seconds in: Idle and Success end on their still, the others loop.
    static func moves(_ state: MascotState, _ s: Double) -> Bool {
        switch state {
        case .idle: return s < idleEnds
        case .success: return s < successEnds
        default: return true
        }
    }
}

/// One mascot, `size` points wide, in a state, moved as `motion` says. It moves only while it's on screen and the app is
/// active, and Idle rests on its still after three floats; the taf list, notifications and widgets draw it with
/// `motion: .still`, so at most one moves at a time.
struct MascotView: View {
    let state: MascotState
    /// The frame, and the face drawn in it: the button's 56 and 46 by default, the call's 220 and 200.
    var size: CGFloat = MascotTiming.buttonFrame
    var face: CGFloat = MascotTiming.buttonFace
    var motion: MascotMotion = .simple
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @State private var onScreen = false
    @State private var settled = false
    @State private var phase = false
    /// Needs you's glow, on its own 3-second cycle.
    @State private var glowing = false
    @State private var ringOut = false
    @State private var dotsTurned = false
    /// Each start's number: Idle settles only on the cycle that started it, never on one started since.
    @State private var generation = 0
    /// When the state began, for the body's motion (`MascotBody`).
    @State private var began = Date()

    private var moving: Bool {
        motion.shown(reduceMotion: reduceMotion) == .simple && onScreen && scenePhase == .active
            && !(state == .idle && settled) && state != .success
    }

    /// The body moves where the mascot moves, Success included (its one jump), until the state's own end.
    private var bodyMoving: Bool {
        motion.shown(reduceMotion: reduceMotion) == .simple && onScreen && scenePhase == .active
    }

    var body: some View {
        ZStack {
            if moving, state == .calling { rings }
            if moving, state == .needsYou {
                Circle().fill(MascotTiming.glowColor).opacity(glowing ? MascotTiming.glowTo : MascotTiming.glowFrom)
                    .blur(radius: face * 0.12).frame(width: face * 1.1, height: face * 1.1)
                    .animation(.easeInOut(duration: MascotTiming.glowPeriod / 2).repeatForever(autoreverses: true), value: glowing)
            }
            if moving, state == .working { dots }
            if bodyMoving {
                // The body's own motion, every frame the screen draws, until the state's end; then its still.
                TimelineView(.animation(paused: !bodyMoving)) { context in
                    let s = context.date.timeIntervalSince(began)
                    if MascotBody.moves(state, s) { posed(MascotBody.pose(state, s)) } else { picture }
                }
            } else {
                picture
            }
        }
        .frame(width: size, height: size)
        .animation(moving ? .easeInOut(duration: MascotTiming.floatPeriod / 2).repeatForever(autoreverses: true) : .default, value: phase)
        .onAppear {
            onScreen = true
            start()
            // Success already shown on appear is its still: only a change to Success jumps.
            if state == .success { began = Date().addingTimeInterval(-MascotBody.successEnds) }
        }
        .onDisappear { onScreen = false; generation += 1; phase = false; ringOut = false; dotsTurned = false; glowing = false }
        .onChange(of: state) { _ in
            settled = false
            // A change of state starts its motion from rest: the only way Success jumps.
            began = Date()
            start()
        }
        .onChange(of: scenePhase) { _ in start() }
        .accessibilityHidden(true)
    }

    private var picture: some View {
        Image("mascot-\(state.rawValue)", bundle: nil).resizable().scaledToFit().frame(width: face, height: face)
    }

    /// The body still in a pose: moved by fractions of the drawn width, then scaled and turned about its pivot.
    private func posed(_ pose: MascotBody.Pose) -> some View {
        let pivot = MascotBody.pivot(state)
        return Image("mascot-body-\(state.rawValue)", bundle: nil).resizable().scaledToFit().frame(width: face, height: face)
            .scaleEffect(x: pose.sx, y: pose.sy, anchor: pivot)
            .rotationEffect(.radians(pose.rot), anchor: pivot)
            .offset(x: pose.dx * face, y: pose.dy * face)
    }


    /// Two rings, each growing and fading on its own repeating animation, the second half a cycle behind: no per-frame
    /// drawing, the compositor runs them.
    private var rings: some View {
        ZStack {
            ForEach(0..<2, id: \.self) { i in
                Circle().stroke(MascotTiming.ringColor, lineWidth: max(1, face / 60))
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
                Circle().fill(MascotTiming.dotColor).frame(width: MascotTiming.dotPoints(face), height: MascotTiming.dotPoints(face))
                    .offset(y: -face * MascotTiming.dotsRadius)
                    .rotationEffect(.degrees(360 * Double(i) / Double(MascotTiming.dots)))
            }
        }
        .rotationEffect(.degrees(dotsTurned ? 360 : 0))
        .animation(.linear(duration: MascotTiming.dotsTurn).repeatForever(autoreverses: false), value: dotsTurned)
    }

    /// Starts the motion the state asks for: the float and breathing, Idle's settling after three floats, Success's bounce.
    private func start() {
        generation += 1
        // A return to the app (scenePhase) or an appear restarts a loop or Idle's breaths, as on Android; Success already
        // shown stays its still, and jumps only on a change to it (`onChange(of: state)`).
        if state != .success { began = Date() }
        guard onScreen else { return }
        guard moving else { phase = false; ringOut = false; dotsTurned = false; glowing = false; return }
        phase = true
        ringOut = state == .calling
        dotsTurned = state == .working
        glowing = state == .needsYou
        if state == .idle {
            let started = generation
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: UInt64(MascotTiming.floatPeriod * Double(MascotTiming.idleSettleLoops) * 1_000_000_000))
                // Only the cycle that started this settles: a state change or a trip off screen since started a new one.
                if generation == started, state == .idle { settled = true; phase = false }
            }
        }
    }
}
