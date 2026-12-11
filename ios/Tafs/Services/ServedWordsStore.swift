import Foundation

/// The served words this iPhone or iPad keeps (docs/ios-app.md, Served words): one pack per language, as tafs cloud last
/// answered it, in Application Support, and when it last asked. The app shows a kept pack's lines (`show`) when it opens and
/// each time it comes back, never under a screen on show, and asks tafs cloud for a newer pack at most once an hour (`ask`).
/// With no pack, a refusal, no network or anything that isn't a pack for the language, the phone keeps what it has, and with
/// nothing kept the build's own lines stand. The phone app's only (`Services`, never the notification extension's `KIFF`):
/// it reads the app's `Screenshots`. One shared store, its only mutable state behind a lock or on the main actor.
final class ServedWordsStore: @unchecked Sendable {
    static let shared = ServedWordsStore()

    /// How often the app asks at most, whether the last ask was answered or not.
    static let every: TimeInterval = 3600
    /// The most a pack may be: a bigger answer isn't read.
    static let most = 2_000_000

    let folder: URL
    let defaults: UserDefaults
    let baseURL: URL
    let session: URLSession
    let build: ServedOverlay.Build?
    /// Off in a screenshots or UI test run (`Screenshots.enabled`): its screens read the build's own lines, and nothing is asked.
    let on: Bool
    @MainActor private var asking = false
    /// The pack laid over the lines now, by language and version: the same pack isn't checked again on each return.
    private var shown: (lang: String, version: String)? {
        get { lock.lock(); defer { lock.unlock() }; return shownNow }
        set { lock.lock(); shownNow = newValue; lock.unlock() }
    }
    private var shownNow: (lang: String, version: String)?
    private let lock = NSLock()

    init(folder: URL? = nil, defaults: UserDefaults = .standard, baseURL: URL = TafsCloud.defaultURL, session: URLSession = .shared,
         build: ServedOverlay.Build? = ServedOverlay.Build.shipped, on: Bool = !Screenshots.enabled) {
        self.folder = folder ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("served-words", isDirectory: true)
        self.defaults = defaults
        self.baseURL = baseURL
        self.session = session
        self.build = build
        self.on = on
    }

    /// The language the app's lines are in now: the catalog's own `_language`.
    static var language: String { Words.built("_language") }

    private func file(_ lang: String) -> URL { folder.appendingPathComponent("\(lang).json") }
    private func askedKey(_ lang: String) -> String { "served_words.asked.\(lang)" }

    /// The kept pack for `lang`, or nil.
    func kept(_ lang: String) -> ServedOverlay.Pack? {
        (try? Data(contentsOf: file(lang))).flatMap { ServedOverlay.Pack.parse($0, lang: lang) }
    }

    /// Lays the kept pack for the app's language over the catalog's lines, or clears what was laid when there's none. Called
    /// before a screen is drawn: at the app's start, on its return, and after a language is picked in the app.
    func show() {
        let lang = Self.language
        guard on, let build, let pack = kept(lang) else {
            Words.served = ("", [:])
            shown = nil
            return
        }
        if let shown, shown.lang == lang, shown.version == pack.version { return }
        Words.served = (lang, ServedOverlay.lines(pack, build: build, built: Words.built))
        shown = (lang, pack.version)
    }

    /// The app opened or came back: shows what's kept, then asks tafs cloud for a newer pack when the last ask is an hour old.
    /// A pack it gets is kept for the next time, never shown under the screen on show.
    @MainActor func opened(now: Date = Date()) {
        show()
        let lang = Self.language
        guard on, build != nil, !asking else { return }
        if let last = defaults.object(forKey: askedKey(lang)) as? Date, now.timeIntervalSince(last) < Self.every, last <= now { return }
        defaults.set(now, forKey: askedKey(lang))
        asking = true
        Task { @MainActor [weak self] in
            await self?.ask(lang)
            self?.asking = false
        }
    }

    /// Asks `GET /v1/app/words?lang=` with the kept pack's `ETag`, and no session. A pack for `lang` is written whole, then
    /// moved into place; anything else keeps what's there.
    func ask(_ lang: String) async {
        var parts = URLComponents(url: baseURL.appendingPathComponent("v1/app/words"), resolvingAgainstBaseURL: false)
        parts?.queryItems = [URLQueryItem(name: "lang", value: lang)]
        guard let url = parts?.url else { return }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
        if let version = kept(lang)?.version { request.setValue("\"\(version)\"", forHTTPHeaderField: "If-None-Match") }
        // As every request to tafs cloud: the app and its build, and this device's zone. No session.
        request.setValue(TafsCloud.app(), forHTTPHeaderField: TafsCloud.appHeader)
        request.setValue(TafsCloud.deviceTimeZone(), forHTTPHeaderField: TafsCloud.timeZoneHeader)
        guard let (data, response) = try? await session.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200, data.count <= Self.most,
              ServedOverlay.Pack.parse(data, lang: lang) != nil else { return }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try? data.write(to: file(lang), options: .atomic)
    }
}
