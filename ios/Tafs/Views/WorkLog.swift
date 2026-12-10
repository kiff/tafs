import SwiftUI

/// What a taf does while it answers, and what it did once it has (kiff/tafs#285): the live
/// line on top, and the steps done under it.
/// Once the answer is in, the steps fold into "Worked for 12 s", which opens them again.
enum WorkLog {
    /// One row of steps: a step, or the tries of the same step one after another.
    struct Row: Equatable {
        let words: String
        let status: AppModel.LiveStep.Status
        let tries: Int
        /// Why it failed or wasn't made, in tafs cloud's words, drawn under it; nil for a step that was done or has none.
        var why: String? = nil
    }

    /// The rows with their whys, grouped exactly as `rows` groups them: a row that failed or wasn't made takes the `why` of
    /// the last try in its own group, as tafs cloud sent it, so two separate rows with the same words each keep their own.
    /// A done row never carries one.
    static func rows(_ steps: [(words: String, status: AppModel.LiveStep.Status, why: String?)], running: Bool) -> [Row] {
        var groups: [[(words: String, status: AppModel.LiveStep.Status, why: String?)]] = []
        for s in steps {
            if let last = groups.last, last[0].words == s.words, [.error, .notMade].contains(last[last.count - 1].status) {
                groups[groups.count - 1].append(s)
            } else {
                groups.append([s])
            }
        }
        let rows = groups.map { g -> Row in
            let status = g[g.count - 1].status
            return Row(words: g[0].words, status: status, tries: g.count, why: status == .done ? nil : g.last { $0.why != nil }?.why)
        }
        return !running && rows.contains { $0.status == .done } ? rows.filter { $0.status != .error } : rows
    }

    /// The steps as rows. Tries of the same step after a failed or unmade one are one row,
    /// with the last try's outcome: trying again until it works is normal. While the run works,
    /// every step that ended shows, a failed one in the failure colour: tafs cloud holds back a
    /// failure the taf goes on to fix, so one that reaches the app is one it chose to show (as on
    /// Android and the Mac). Once the run ends, a failed step is left out once something worked;
    /// when nothing worked, the failures say why. A step not made and not tried again stays: it
    /// isn't a failure, and it wasn't done.
    static func rows(_ steps: [(words: String, status: AppModel.LiveStep.Status)], running: Bool) -> [Row] {
        var groups: [[(words: String, status: AppModel.LiveStep.Status)]] = []
        for s in steps {
            if let last = groups.last, last[0].words == s.words, [.error, .notMade].contains(last[last.count - 1].status) {
                groups[groups.count - 1].append(s)
            } else {
                groups.append([s])
            }
        }
        let rows = groups.map { g in Row(words: g[0].words, status: g[g.count - 1].status, tries: g.count) }
        return !running && rows.contains { $0.status == .done } ? rows.filter { $0.status != .error } : rows
    }

    /// A step's words as the list shows them: tafs cloud's, without the live "…", so the live list reads the same once it
    /// folds. Nil when there are none: a step with no words is left out, never shown by its tool's name (docs/chat.md).
    static func shown(_ words: String?) -> String? {
        guard var w = words?.trimmingCharacters(in: .whitespacesAndNewlines), !w.isEmpty else { return nil }
        while w.hasSuffix("…") || w.hasSuffix("...") { w = String(w.dropLast(w.hasSuffix("…") ? 1 : 3)).trimmingCharacters(in: .whitespaces) }
        return w.isEmpty ? nil : w
    }

    /// "12 s", "1 min 5 s".
    static func duration(ms: Int) -> String {
        let s = Swift.max(1, Int((Double(ms) / 1000).rounded()))
        return s < 60 ? Words.Work.Duration.seconds(seconds: "\(s)") : Words.Work.Duration.minutes(minutes: "\(s / 60)", seconds: "\(s % 60)")
    }
}

/// The work of the answer streaming now: the live line on top, as Android draws it (tafs
/// cloud's `state`, with a step's words or Coach's own progress note; before it comes, the
/// step in progress, or what it's at), and the steps done so far. Nothing while it only
/// writes, with no step taken. The model's thinking text is never drawn (`LiveAnswer.line`).
struct LiveWork: View {
    @EnvironmentObject private var model: AppModel
    let live: AppModel.LiveAnswer

    var body: some View {
        let at = live.steps.lastIndex { $0.status == .running }
        let current = at.map { live.steps[$0] }
        // Each step that ended, in its words; one tafs cloud has no words for is left out, never named by its tool.
        let done = live.steps.enumerated().filter { $0.offset != at }
            .compactMap { s in Self.words(s.element, model).map { (words: $0, status: s.element.status) } }
        let rows = WorkLog.rows(done, running: true)
        let writing = !live.text.isEmpty
        if current != nil || !writing || !rows.isEmpty {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 8) {
                    ProgressView().controlSize(.mini).tint(Theme.dim)
                    Text(live.line(current: current.flatMap { Self.words($0, model) }))
                        .scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.dim)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .accessibilityElement(children: .combine)
                if !rows.isEmpty { StepList(rows: rows) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("work-block")
        }
    }

    static func words(_ step: AppModel.LiveStep, _ model: AppModel) -> String? {
        WorkLog.shown(step.words ?? model.chatStepWords(step.tool))
    }
}

/// Steps done, under the step in progress or under "Worked for".
struct StepList: View {
    let rows: [WorkLog.Row]
    @Environment(\.layoutDirection) private var direction

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Image(systemName: Self.mark(row.status)).flipsForRightToLeftLayoutDirection(row.status == .notMade)
                        .scaledFont(11, relativeTo: .caption)
                        .foregroundColor(row.status == .error ? Theme.no : row.status == .held ? Theme.amber : Theme.dim)
                        .frame(width: 14)
                    Text(Words.shown(Self.past(row.words), direction)).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.soft)
                        .fixedSize(horizontal: false, vertical: true)
                    if row.status == .notMade, row.why == nil {
                        Text(Words.Chat.Work.notMadeReadFirst).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim)
                    } else if row.tries > 1 {
                        Text(Words.Chat.Work.tries(count: row.tries)).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim)
                    }
                }
                // Why it failed or wasn't made, tafs cloud's words, on the line under it (as Android's `TafChatView`), read
                // with its step as one element.
                if let why = row.why {
                    Text(verbatim: KIFFMapping.visible(why)).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.leading, 22)
                        .accessibilityIdentifier("work.step.why")
                }
                }
                .accessibilityElement(children: .combine)
            }
        }
        .padding(.leading, 6)
        .overlay(alignment: .leading) { Rectangle().fill(Theme.line).frame(width: 1) }
        .padding(.leading, 4)
    }

    static func mark(_ status: AppModel.LiveStep.Status) -> String {
        switch status {
        case .running: return "circle.dotted"
        case .done: return "checkmark"
        case .error: return "exclamationmark.circle"
        case .held: return "hand.raised"
        case .notMade: return "arrow.uturn.left"
        }
    }

    /// A step's words without the trailing "…" they have while it runs.
    static func past(_ words: String) -> String {
        words.hasSuffix("…") ? String(words.dropLast()) : words
    }
}

/// A finished answer's work, folded: "Worked for 12 s ›", which opens its steps.
struct WorkSummary: View {
    @EnvironmentObject private var model: AppModel
    let work: TafsCloud.Work
    /// Coach's work: its steps in Coach's words, never "Asking KIFF to run planque" (the 870
    /// test), and without what it showed, as while it works.
    var coach = false
    @State private var open = false
    /// Right to left, the closed chevron points left, so it turns the other way to point down.
    @Environment(\.layoutDirection) private var direction

    var body: some View {
        // Each step in its words, tafs cloud's (`words`) else the app's for the tool; one with none is left out, never named
        // by its tool (docs/chat.md).
        let shown = work.steps.compactMap { step in Self.words(step, coach: coach, model).map { (step: step, words: $0) } }
        let rows = WorkLog.rows(shown.map { (words: $0.words, status: $0.step.notMade ? .notMade : $0.step.error ? .error : .done, why: $0.step.why) },
                                running: false)
        VStack(alignment: .leading, spacing: 6) {
            Button { withMotion(.easeOut(duration: 0.25)) { open.toggle() } } label: {
                HStack(spacing: 4) {
                    Text(Words.Chat.Work.workedFor(ms: "\(WorkLog.duration(ms: work.ms))"))
                    Image(systemName: "chevron.forward").rotationEffect(.degrees(open ? (direction == .rightToLeft ? -90 : 90) : 0))
                }
                .scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.dim)
            }
            .buttonStyle(.drivablePlain)
            .accessibilityLabel(Words.Chat.Work.workedForSteps(count: rows.count, took: WorkLog.duration(ms: work.ms)))
            .accessibilityHint(open ? Words.Chat.Work.hidesSteps : Words.Chat.Work.showsSteps)
            if open { StepList(rows: rows).transition(.opacity) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("work-summary")
    }

    static func words(_ step: TafsCloud.Work.Step, coach: Bool, _ model: AppModel) -> String? {
        // Coach's steps are in Coach's words only, never "Asking KIFF to run planque" (the 870 test).
        if coach { return WorkLog.shown(AppModel.activityWords(step.tool)) }
        return WorkLog.shown(step.words ?? model.chatStepWords(step.tool))
    }
}

/// An answer streaming in: its text shown at an even pace, not in the bursts it arrives in,
/// catching up within a few frames, and with any formatting still being written closed, so
/// no Markdown symbol shows on the way. With Reduce Motion, all of it at once.
struct SteadyMarkdown: View {
    let text: String
    var size: CGFloat = 16
    /// An answer's words: links drawn as `ChatLinks` draws them (`MarkdownText.answer`).
    var answer = false
    /// How many characters show; nil shows all.
    @State private var shown: Int?

    var body: some View {
        let healed = MarkdownBlock.healed(text)
        MarkdownText(healed, visible: shown, size: size, answer: answer)
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("answer-streaming")
            .task(id: text) {
                let target = MarkdownText(healed, answer: answer).length
                guard !Motion.reduced else { shown = nil; return }
                // The first words show at once; what comes after, paced.
                var at = Swift.min(shown ?? target, target)
                shown = at
                while at < target, !Task.isCancelled {
                    at = Swift.min(target, at + Swift.max(2, (target - at + 5) / 6))
                    shown = at
                    try? await Task.sleep(nanoseconds: 16_000_000)
                }
            }
    }
}
