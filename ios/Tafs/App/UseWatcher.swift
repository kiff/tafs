import UIKit
import UIKit.UIGestureRecognizerSubclass

/// Tells the app each time the person touches the screen, without taking the touch: a recognizer that never recognizes,
/// on each of the app's windows. A held approval window is renewed by use (`AppModel.usedApp`), so the fingerprint session
/// lasts while the person uses the app and ends after five minutes without.
final class UseWatcher: UIGestureRecognizer, UIGestureRecognizerDelegate {
    private let used: @MainActor () -> Void

    init(_ used: @escaping @MainActor () -> Void) {
        self.used = used
        super.init(target: nil, action: nil)
        cancelsTouchesInView = false
        delaysTouchesBegan = false
        delaysTouchesEnded = false
        delegate = self
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
        used()
        // Never recognized: every other gesture and control gets the touch as before.
        state = .failed
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                           shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer) -> Bool { true }

    /// Puts one on each window of the app's scenes that has none yet.
    @MainActor static func install(_ used: @escaping @MainActor () -> Void) {
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
            for window in scene.windows where !(window.gestureRecognizers ?? []).contains(where: { $0 is UseWatcher }) {
                window.addGestureRecognizer(UseWatcher(used))
            }
        }
    }
}
