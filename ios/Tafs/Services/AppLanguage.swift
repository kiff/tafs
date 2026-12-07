import Foundation
import SwiftUI
import UIKit

/// The language tafs's lines are in, and the person's pick of it in the app (Account › Language).
/// Each language is named in itself ("Français", "Polski"), as the system names it, so someone in a
/// language they don't read still finds theirs. The pick applies at once: the lines are read from
/// that language's catalog (`Words.bundle`), and it's kept for the next launch, where iOS's own
/// Settings › tafs › Language shows the same (`AppleLanguages`). The device's language clears it.
enum AppLanguage {
    /// The language picked in the app, by its code. Not set: the device's language. iOS keeps the
    /// app's own languages beside it (`AppleLanguages`), which its Settings page shows.
    static let key = "tafs.language"

    static func name(of identifier: String = Words.locale.identifier) -> String {
        let locale = Locale(identifier: identifier)
        let code = locale.language.languageCode?.identifier ?? identifier
        // A regional variant the app ships beside its language (pt-BR beside pt) is named with its region,
        // "Português (Brasil)", so the two rows of the picker read apart.
        let variant = Words.languages.contains(identifier) && identifier.contains("-")
        let name = (variant ? locale.localizedString(forIdentifier: identifier) : nil) ?? locale.localizedString(forLanguageCode: code) ?? code
        return name.prefix(1).uppercased(with: locale) + name.dropFirst()
    }

    /// The language picked in the app, only one the app ships. None: the device's.
    static func chosen(_ defaults: UserDefaults = .standard) -> String? {
        defaults.string(forKey: key).flatMap { Words.languages.contains($0) ? $0 : nil }
    }

    /// At launch: the lines are read in the language picked in the app, else in the system's pick.
    static func apply(_ defaults: UserDefaults = .standard) {
        Words.bundle = chosen(defaults).map { bundle(for: $0) } ?? .main
    }

    /// Picks a language, or the device's with `nil`, and applies it at once. Kept for the next launch,
    /// in the app's own iOS setting too.
    static func choose(_ code: String?, defaults: UserDefaults = .standard) {
        // The words first, then the windows turned, then the pick kept: keeping it redraws the screens, which must read the new
        // words and be built in the new direction.
        let picked = code.flatMap { Words.languages.contains($0) ? $0 : nil }
        if defaults === UserDefaults.standard {
            MainActor.assumeIsolated { turn(TafsApp.direction(for: picked ?? "")) }
        }
        if let code, Words.languages.contains(code) {
            Words.bundle = bundle(for: code)
            defaults.set([code], forKey: "AppleLanguages")
            defaults.set(code, forKey: key)
        } else {
            defaults.removeObject(forKey: "AppleLanguages")
            Words.bundle = bundle(for: deviceLanguage(preferred: Locale.preferredLanguages))
            defaults.removeObject(forKey: key)
        }
    }

    /// The device's language as the app ships it: the first of the person's languages the app has, a regional
    /// variant first where the app ships one for that region (pt-BR in Brazil, pt in Portugal), else English. Only the
    /// app's own lines read the variant: KIFF's pages and kiff.dev's open in its language (`KIFFClient.screenLanguages`).
    static func deviceLanguage(preferred: [String], shipped: [String] = Words.languages) -> String {
        for tag in preferred {
            let parts = tag.replacingOccurrences(of: "_", with: "-").split(separator: "-").map(String.init)
            guard let code = parts.first?.lowercased() else { continue }
            if let region = parts.dropFirst().first(where: { $0.count == 2 }), shipped.contains("\(code)-\(region.uppercased())") {
                return "\(code)-\(region.uppercased())"
            }
            if shipped.contains(code) { return code }
            // Chinese is two languages as the app ships it: Traditional ("zh-Hant") when the person's tag says the script, or,
            // with no script, a region that writes it (Taiwan, Hong Kong, Macau). Simplified isn't shipped, so it is skipped.
            if code == "zh", shipped.contains("zh-Hant"), KIFFClient.isTraditionalChinese(parts) { return "zh-Hant" }
            // Serbian is two scripts and the app ships the Latin one ("sr-Latn"): a tag that says Latin gets it, a Cyrillic one is skipped.
            if code == "sr", shipped.contains("sr-Latn"), KIFFClient.isLatinScript(parts) { return "sr-Latn" }
        }
        return "en"
    }

    /// Whether a language is written right to left (Arabic, Urdu, Hebrew, Persian), from the system's own data for it, never
    /// a list of ours. The screens follow it at once when the language is picked in the app: SwiftUI takes its layout
    /// direction from the system's language, not from the locale the app sets, so the words alone would change.
    static func isRightToLeft(_ identifier: String) -> Bool {
        Locale.Language(identifier: identifier).characterDirection == .rightToLeft
    }

    /// Turns every window to `direction` in place, as a fresh launch in that language draws (the owner's pick B, 6 Dec: no
    /// reopen). UIKit reads its direction from `AppleLanguages` once, at launch, so each part that holds it is set: the
    /// views' attribute for every view made from now on (`appearance()`), the scenes' and windows' own direction trait
    /// (iOS 17+, which the iPad's split view and a sheet over it read), and every view already in a window, taken out and put
    /// back, so the attribute reaches it as it joins the window again. A sheet that's open stays open. SwiftUI's own
    /// direction follows the pick in `TafsApp`.
    @MainActor static func turn(_ direction: LayoutDirection) {
        let rightToLeft = direction == .rightToLeft
        let attribute: UISemanticContentAttribute = rightToLeft ? .forceRightToLeft : .forceLeftToRight
        UIView.appearance().semanticContentAttribute = attribute
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
            if #available(iOS 17.0, *) { scene.traitOverrides.layoutDirection = rightToLeft ? .rightToLeft : .leftToRight }
            for window in scene.windows {
                if #available(iOS 17.0, *) { window.traitOverrides.layoutDirection = rightToLeft ? .rightToLeft : .leftToRight }
                window.semanticContentAttribute = attribute
                for view in window.subviews {
                    view.removeFromSuperview()
                    window.addSubview(view)
                }
                // Every view controller in the window, a sheet that's open (and what it shows) included: a presented one
                // takes its direction from its own traits and views, which the window's don't reach (CI's first run: the
                // root turned, Settings' sheet over it didn't).
                if let root = window.rootViewController { turn(root, attribute) }
                window.setNeedsLayout()
                window.layoutIfNeeded()
            }
        }
    }

    /// One view controller, the ones it holds and the one it presents, each with its views, turned to `attribute`.
    @MainActor private static func turn(_ controller: UIViewController, _ attribute: UISemanticContentAttribute) {
        if #available(iOS 17.0, *) {
            controller.traitOverrides.layoutDirection = attribute == .forceRightToLeft ? .rightToLeft : .leftToRight
        }
        if controller.isViewLoaded { turn(controller.view, attribute) }
        controller.children.forEach { turn($0, attribute) }
        if let presented = controller.presentedViewController, presented.presentingViewController === controller {
            turn(presented, attribute)
        }
    }

    /// A view and every view in it, turned to `attribute` and laid out again; a list's layout is worked out again too.
    @MainActor private static func turn(_ view: UIView, _ attribute: UISemanticContentAttribute) {
        view.semanticContentAttribute = attribute
        (view as? UICollectionView)?.collectionViewLayout.invalidateLayout()
        view.subviews.forEach { turn($0, attribute) }
        view.setNeedsLayout()
    }

    /// A shipped language's catalog. One the app doesn't hold reads as the system's pick.
    static func bundle(for code: String) -> Bundle {
        guard let path = Bundle.main.path(forResource: code, ofType: "lproj"), let found = Bundle(path: path) else { return .main }
        return found
    }
}
