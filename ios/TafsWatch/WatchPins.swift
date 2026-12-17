import Foundation

/// The tafs pinned on this watch, and the ones talked to lately from it (`design/watch-talk-mockup`, frames 0 and 0b; the
/// owner's (b), 13 Dec): kept on the watch only, as tafs cloud's ids, never a name or anything said. Coach's home lists them
/// first, each with Talk; Pin and Unpin are on the taf's own page. Both go with the rest of the watch's data at sign-out.
enum WatchPins {
    static let pinsKey = "watch.pins"
    static let latelyKey = "watch.lately"
    /// Up to four pinned, as the tile and the complication show.
    static let most = 4
    /// With nothing pinned, the two tafs talked to last.
    static let lately = 2

    /// `ids` with `id` pinned (last) or unpinned; past four, the oldest pin goes.
    static func toggled(_ id: String, in ids: [String]) -> [String] {
        guard !id.isEmpty else { return ids }
        if ids.contains(id) { return ids.filter { $0 != id } }
        return Array((ids + [id]).suffix(most))
    }

    /// `ids` with `id` talked to now: first, each once, four kept.
    static func talked(_ id: String, in ids: [String]) -> [String] {
        guard !id.isEmpty else { return ids }
        return Array(([id] + ids.filter { $0 != id }).prefix(most))
    }

    /// What Coach's home lists first: the pinned tafs in their order, or, with none, up to two talked to lately; a taf no longer
    /// listed (removed, or halted) is left out. `pinned` says which.
    static func first(tafs: [WatchTaf], pins: [String], lately recent: [String]) -> (tafs: [WatchTaf], pinned: Bool) {
        let callable = tafs.filter { !$0.halted }
        let pinnedTafs = pins.compactMap { id in callable.first { $0.id == id } }
        if !pinnedTafs.isEmpty { return (pinnedTafs, true) }
        return (Array(recent.compactMap { id in callable.first { $0.id == id } }.prefix(lately)), false)
    }

    static func split(_ raw: String) -> [String] { raw.split(separator: ",").map(String.init).filter { !$0.isEmpty } }
    static func joined(_ ids: [String]) -> String { ids.joined(separator: ",") }

    /// Notes a call from this watch.
    static func noteTalked(_ id: String, defaults: UserDefaults = .standard) {
        defaults.set(joined(talked(id, in: split(defaults.string(forKey: latelyKey) ?? ""))), forKey: latelyKey)
    }

    /// Signed out, or another account: both lists go.
    static func forget(defaults: UserDefaults = .standard) {
        defaults.removeObject(forKey: pinsKey)
        defaults.removeObject(forKey: latelyKey)
    }
}
