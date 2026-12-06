import Foundation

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
