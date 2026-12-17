import AVFoundation
import SwiftUI

/// A run's result in the taf's chat (work#337's card), as Linux's, Windows' and Android's: where it came from and when, its
/// kind and count, its title, then its body; ▶ reads it aloud, and "Want more?" reads `spoken.more` when the taf wrote one.
/// Every word may be a stranger's, so all of it is drawn as plain text (`Text(verbatim:)`): no link made tappable, no
/// Markdown, nothing it names loaded, and nothing acts on it. A long result's file opens in Files, by its id.
struct ResultCardView: View {
    @EnvironmentObject private var model: AppModel
    let card: TafsCloud.ResultCard
    /// The taf, by tafs cloud's id: where its file is looked for in Files.
    let taf: String
    @StateObject private var voice = ResultVoice()

    var body: some View {
        let time = ChatTime.time(card.at, zone: AccountTime.zone)
        Panel {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(verbatim: card.from.isEmpty ? time : "\(card.from) · \(time)")
                    .scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim)
                Spacer(minLength: 8)
                if let head = card.head {
                    Text(verbatim: head).scaledFont(12, weight: .semibold, relativeTo: .caption).foregroundColor(Theme.soft)
                }
            }
            if let title = card.title {
                Text(verbatim: title).scaledFont(16, weight: .semibold).foregroundColor(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
            }
            content
            if ResultVoice.speaks, card.readAloud != nil || card.more != nil {
                HStack(spacing: 12) {
                    // No ▶ where the device has no voice for the app's language.
                    if let lines = card.readAloud, ResultVoice.speaks {
                        Button { voice.say(lines) } label: {
                            Label(Words.Result.readAloud, systemImage: "play.fill").scaledFont(13, weight: .semibold)
                        }
                        .buttonStyle(.bordered).tint(Theme.soft)
                        .accessibilityIdentifier("result.read_aloud")
                    }
                    if let more = card.more, ResultVoice.speaks {
                        Button(Words.Result.wantMore) { voice.say([more]) }
                            .buttonStyle(.bordered).tint(Theme.soft)
                            .accessibilityIdentifier("result.want_more")
                    }
                }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text(verbatim: card.label(time: time)))
        .accessibilityIdentifier("result.card")
        .onDisappear { voice.stop() }
    }

    @ViewBuilder
    private var content: some View {
        switch card.body {
        case .note(let line):
            Text(verbatim: line).scaledFont(14).foregroundColor(Theme.soft)
        case .summary(let text, let fields):
            if let text { plain(text) }
            ForEach(Array(fields.enumerated()), id: \.offset) { _, field in
                HStack(alignment: .firstTextBaseline) {
                    Text(verbatim: field.label).scaledFont(13).foregroundColor(Theme.soft)
                    Spacer(minLength: 8)
                    Text(verbatim: field.value).scaledFont(13, weight: .semibold).foregroundColor(Theme.ink)
                        .multilineTextAlignment(.trailing)
                }
            }
        case .list(let items):
            VStack(alignment: .leading, spacing: 6) {
                ForEach(Array(items.enumerated()), id: \.offset) { i, item in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(verbatim: "\(Words.number(i + 1)).").scaledFont(13).monospacedDigit().foregroundColor(Theme.dim)
                        plain(item)
                    }
                }
            }
        case .table(let columns, let rows):
            // The columns in full, then each row; wider than the card scrolls sideways, never cut.
            ScrollView(.horizontal, showsIndicators: true) {
                Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 6) {
                    GridRow {
                        ForEach(Array(columns.enumerated()), id: \.offset) { _, c in
                            Text(verbatim: c).scaledFont(12, weight: .semibold).foregroundColor(Theme.dim)
                        }
                    }
                    ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                        GridRow {
                            ForEach(Array(row.enumerated()), id: \.offset) { _, cell in
                                Text(verbatim: cell).scaledFont(13).foregroundColor(Theme.ink)
                            }
                        }
                    }
                }
            }
        case .file(let short, let file, let line):
            plain(short)
            NavigationLink { ResultFileView(id: file.id, taf: taf, store: CloudFilesStore(cloud: model.cloud)) } label: {
                Label(line, systemImage: "doc").scaledFont(13, weight: .semibold).foregroundColor(Theme.ink)
                    .frame(minHeight: 44).contentShape(Rectangle())
            }
            .buttonStyle(.drivablePlain)
            .accessibilityIdentifier("result.file")
        case .short(let line):
            plain(line)
        case .answer(let text, let cut):
            plain(cut ? text + "…" : text)
        }
    }

    private func plain(_ s: String) -> some View {
        Text(verbatim: s).scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
    }
}

/// A result's file, from Files by its id: the file's own page once the account's list has it, else the taf's files.
private struct ResultFileView: View {
    let id: String
    let taf: String
    @StateObject private var files: FilesModel

    init(id: String, taf: String, store: FilesStore) {
        self.id = id
        self.taf = taf
        _files = StateObject(wrappedValue: FilesModel(store: store))
    }

    var body: some View {
        Group {
            switch files.state {
            case .loading: ProgressView()
            case .loaded(let all):
                if let file = all.first(where: { $0.id == id }) {
                    FileDetailView(file: file, files: files)
                } else {
                    FilesView(taf: taf, store: files.store)
                }
            case .failed: FilesView(taf: taf, store: files.store)
            }
        }
        .task { await files.load() }
    }
}

/// ▶'s voice: the lines one after another, in the app's language, from the device's own speech. Nothing in them acts.
@MainActor
final class ResultVoice: NSObject, ObservableObject, AVSpeechSynthesizerDelegate {
    private let synthesizer = AVSpeechSynthesizer()
    /// Whether Read aloud set the audio session up, so it hands it back once nothing is being read.
    private var holdsSession = false

    override init() {
        super.init()
        synthesizer.delegate = self
    }

    /// The device's voice for the app's language; nil where it has none.
    nonisolated static var voice: AVSpeechSynthesisVoice? { AVSpeechSynthesisVoice(language: Words.locale.identifier(.bcp47)) }
    nonisolated static var speaks: Bool { voice != nil }

    /// Says the lines one after another; a new tap stops what was being read first. The audio session is set for
    /// spoken playback first: dictation leaves it recording only, and the default one is muted by the silent switch,
    /// so without this the button did nothing a person could hear.
    func say(_ lines: [String]) {
        stop()
        // A live call holds the session (`CallAudioRoute`'s play-and-record): its audio is never taken from it.
        let session = AVAudioSession.sharedInstance()
        if session.category != .playAndRecord {
            try? session.setCategory(.playback, mode: .spokenAudio)
            try? session.setActive(true)
            holdsSession = true
        }
        let voice = Self.voice
        for line in lines where !line.isEmpty {
            let u = AVSpeechUtterance(string: line)
            u.voice = voice
            synthesizer.speak(u)
        }
    }

    func stop() {
        if synthesizer.isSpeaking { synthesizer.stopSpeaking(at: .immediate) }
    }

    /// Once the last line is read, or reading is stopped, the session goes back, telling other apps: music another app
    /// was playing resumes. Only while it's still the one Read aloud set: dictation or a call that took it since keeps it,
    /// running, and Read aloud lets go of it without touching it.
    private func release() {
        guard holdsSession, !synthesizer.isSpeaking else { return }
        holdsSession = false
        let session = AVAudioSession.sharedInstance()
        guard session.category == .playback, session.mode == .spokenAudio else { return }
        try? session.setActive(false, options: .notifyOthersOnDeactivation)
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        Task { @MainActor in self.release() }
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        Task { @MainActor in self.release() }
    }
}
