import SwiftUI
import UIKit

/// Watching a run, behind `on` (off in every build): customers don't reach it until the page masking it relies on is live
/// in the hosted browser and the owner's Chrome. Until then the taf's setup doesn't offer Watch the run.
enum RunWatch {
    static let on = false

    /// Whether the taf's setup offers Watch the run on a connection: only while `on`, only for a connection in planque's
    /// hosted browser, only on KIFF, and only to whoever manages the taf (planque refuses anyone else).
    static func offered(way: String?, mode: AppModel.Mode, manages: Bool, on: Bool = RunWatch.on) -> Bool {
        on && way == "cloud" && mode == .kiff && manages
    }
}

/// A taf's run in planque's hosted browser, as it goes (Coach step 4b): the page its latest step ended on, refreshed while
/// the sheet is open, with the step under it in planque's words. View only: nothing here acts on the page. Every password,
/// card and code field and every other site's frame is covered, a page that takes a payment is never shown, and nothing is
/// kept, here or at planque. Opened from a cloud connection on the taf's setup.
struct RunWatchView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    let grant: String

    enum Phase: Equatable {
        case starting
        case watching(PlanqueClient.RunWatchFrame?)
        case ended
        case failed(String)
    }

    @State private var phase: Phase = .starting
    /// Bumped by Watch again, which restarts the poll with a new link.
    @State private var round = 0

    /// How often the sheet asks for the latest picture.
    static let every: Duration = .milliseconds(1500)
    /// Polls that may fail in a row before the sheet says so.
    static let failuresShown = 3

    var body: some View {
        NavStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    content
                    Text(Words.WatchRun.covered).scaledFont(13).foregroundColor(Theme.dim).fixedSize(horizontal: false, vertical: true)
                }
                .padding(16)
            }
            .background(Theme.background)
            .navigationTitle(Words.WatchRun.title)
            .inlineTitle()
            .toolbar {
                ToolbarItem(placement: .trailingBar) { Button(Words.Common.done) { dismiss() } }
            }
        }
        .task(id: round) { await watch() }
    }

    @ViewBuilder private var content: some View {
        switch phase {
        case .starting, .watching(nil):
            ProgressView().frame(maxWidth: .infinity, minHeight: 160)
        case .watching(.picture(let jpeg, let step, let at)?):
            if let image = UIImage(data: jpeg) {
                Image(uiImage: image)
                    .resizable().scaledToFit()
                    .frame(maxWidth: .infinity)
                    .overlay(RoundedRectangle(cornerRadius: 6).stroke(Theme.dim.opacity(0.3)))
                    .accessibilityLabel(Text(step))
                    .accessibilityIdentifier("watch_run.picture")
            }
            stepLine(step, at: at)
        case .watching(.held(let why, let step)?):
            Text(why == "look_payment" ? Words.WatchRun.payment : Words.WatchRun.held)
                .scaledFont(15).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("watch_run.held")
            if let step { stepLine(step, at: nil) }
        case .watching(.idle?):
            Text(Words.WatchRun.idle).scaledFont(15).foregroundColor(Theme.dim).fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("watch_run.idle")
        case .ended, .watching(.ended?):
            Text(Words.WatchRun.ended).scaledFont(15).foregroundColor(Theme.dim)
            Button(Words.WatchRun.again) { round += 1 }.buttonStyle(OutlineButtonStyle())
                .accessibilityIdentifier("watch_run.again")
        case .failed(let why):
            Text(why).scaledFont(15).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
            Button(Words.Common.tryAgain) { round += 1 }.buttonStyle(OutlineButtonStyle())
        }
    }

    private func stepLine(_ step: String, at: Date?) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            if !step.isEmpty {
                Text(verbatim: step).scaledFont(14, weight: .semibold).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("watch_run.step")
            }
            if let at { Text(at.formatted(date: .omitted, time: .standard)).scaledFont(13).foregroundColor(Theme.dim) }
        }
    }

    /// Asks planque for a link, then polls it while the sheet is open: until it ends, or fails `failuresShown` times in a
    /// row. A failed poll in between keeps the last picture.
    private func watch() async {
        phase = .starting
        let link: URL
        do {
            link = try await model.startRunWatch(grant: grant)
        } catch {
            phase = .failed(error.localizedDescription)
            return
        }
        phase = .watching(nil)
        var failures = 0
        while !Task.isCancelled {
            do {
                let frame = try await model.runWatchFrame(link)
                failures = 0
                if frame == .ended {
                    phase = .ended
                    return
                }
                phase = .watching(frame)
            } catch {
                if Task.isCancelled { return }
                failures += 1
                if failures >= Self.failuresShown {
                    phase = .failed(error.localizedDescription)
                    return
                }
            }
            try? await Task.sleep(for: Self.every)
        }
    }
}
