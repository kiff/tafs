import SwiftUI

/// Several questions an agent asks at once (kiff/tafs#138, item 57), drawn from its
/// component: every question, option and line is the agent's. The app adds two things to
/// every card: "Something else…" under each question, for the owner's own words, and
/// "Chat about this", which puts the card away so the owner talks it through instead.
struct QuestionsCard: View {
    @EnvironmentObject private var model: AppModel
    let component: SetupComponent

    @State private var selection = QuestionSelection()
    @State private var chatting = false

    private var questions: [SetupComponent.Question] { component.questions ?? [] }

    var body: some View {
        if let answer = model.setupThread.answer(to: component.id) {
            OutcomeLine(text: Words.Coach.Questions.yourAnswers + (answer.words ?? QuestionAnswers.words(answer.text, questions: questions) ?? answer.text), tone: Theme.ok)
        } else if let recorded = model.setupThread.recorded(component.id), recorded.takenBack {
            // Coach took it back: tafs cloud's own words for that, or that Coach changed the request where it sends none, and
            // never that the person answered it. Nothing left to tap.
            let said = recorded.words.trimmingCharacters(in: .whitespacesAndNewlines)
            OutcomeLine(text: said.isEmpty ? Words.Coach.setupChangedRequestSeeBelow : said, tone: Theme.dim, mark: "arrow.uturn.backward.circle")
        } else if model.setupThread.recorded(component.id)?.state == "wrote" {
            // Answered by a message the person typed while it waited: folded, and no choice left to give a second answer.
            OutcomeLine(text: Words.Coach.Answer.wrote, tone: Theme.ok)
        } else if model.setupThread.recorded(component.id)?.state == "no_answer" {
            // It stopped waiting with no answer, and Coach didn't take it back: tafs cloud's word for that, as the other apps draw
            // it, and nothing left to tap on a card that no longer waits.
            OutcomeLine(text: Words.Coach.Answer.noAnswer, tone: Theme.dim, mark: "clock")
        } else if chatting {
            HStack(spacing: 8) {
                Text(Words.Coach.Questions.talking).scaledFont(13).foregroundColor(Theme.soft)
                Button(Words.Coach.Questions.showAgain) { chatting = false }.scaledFont(13, weight: .semibold).foregroundColor(Theme.coach)
            }
        } else {
            Panel {
                if let text = component.text, !text.isEmpty {
                    Text(text).scaledFont(15).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                }
                HStack {
                    Eyebrow(text: component.title ?? Words.Coach.setupNeeds)
                    Spacer()
                    Text(Words.Coach.Questions.answeredOf(answered: "\(answeredCount)", total: "\(questions.count)")).scaledFont(12, design: .monospaced).foregroundColor(Theme.dim)
                }
                ForEach(Array(questions.enumerated()), id: \.element.id) { i, q in
                    question(q, number: i + 1)
                }
                Divider()
                WrapRow(spacing: 12) {
                    Button { send() } label: { Text(Words.Coach.Questions.send) }
                        .buttonStyle(PrimaryButtonStyle())
                        // The questions' answer carries the confirm mark (docs/drive.md).
                        .confirming()
                        .disabled(answeredCount < questions.count || busy)
                    Button {
                        chatting = true
                        Haptics.tap()
                    } label: {
                        Label(Words.Coach.Questions.chatAbout, systemImage: "bubble.left")
                            .scaledFont(15, weight: .semibold).foregroundColor(Theme.coach)
                    }
                    .buttonStyle(.drivablePlain)
                }
                CardNote(id: component.id)
            }
        }
    }

    /// Answered on this phone. Setup at work doesn't stop a tap: the answer waits for it
    /// (kiff/tafs#236, item 2).
    private var busy: Bool { model.isAnswered(component) }

    @ViewBuilder private func question(_ q: SetupComponent.Question, number: Int) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("\(number). \(q.text)").scaledFont(16, weight: .semibold).foregroundColor(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
            // A question with no choice is what only its person can type: its box stands open, with no "Something else…".
            if !q.options.isEmpty {
                WrapRow(spacing: 8) {
                    ForEach(q.options, id: \.self) { o in
                        choice(o.label, detail: o.description, on: selection.picked[q.id]?.contains(o.value) == true) { selection.pick(q, o.value) }
                    }
                    choice(Words.Coach.Questions.somethingElse, detail: nil, on: selection.ownOpen.contains(q.id)) { selection.toggleOwn(q) }
                }
            }
            if selection.writes(q) {
                DriveField(Words.Coach.ownAnswer, text: Binding(get: { selection.own[q.id] ?? "" }, set: { selection.own[q.id] = $0 }))
                    .scaledFont(15)
                    .padding(.horizontal, 14).padding(.vertical, 12)
                    .background(Theme.panel)
                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.coach))
                    .accessibilityLabel(Words.Coach.Questions.ownAnswerTo(text: "\(q.text)"))
            }
            if let note = q.note, !note.isEmpty {
                Text(note).scaledFont(13).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private func choice(_ label: String, detail: String?, on: Bool, _ action: @escaping () -> Void) -> some View {
        Button {
            Haptics.tap()
            action()
        } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(label).scaledFont(15, weight: on ? .semibold : .regular)
                    .fixedSize(horizontal: false, vertical: true)
                if let detail, !detail.isEmpty {
                    Text(detail).scaledFont(12).opacity(0.8).fixedSize(horizontal: false, vertical: true)
                }
            }
            .multilineTextAlignment(.leading)
            .foregroundColor(on ? Theme.onFill : Theme.ink)
            .padding(.horizontal, 16).padding(.vertical, 10)
            .frame(minHeight: 44)
            .background(on ? Theme.coach : Theme.panel)
            // A capsule cuts the corners off an option that wraps to a second line; a rounded
            // rectangle keeps its words inside (kiff/tafs#236, item 32).
            .overlay(RoundedRectangle(cornerRadius: 22).stroke(on ? Theme.coach : Theme.ink.opacity(0.18)))
            .clipShape(RoundedRectangle(cornerRadius: 22))
        }
        .buttonStyle(.drivablePlain)
        .disabled(busy)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    private func answer(_ q: SetupComponent.Question) -> QuestionAnswers.Answer? { selection.answer(q) }

    private var answeredCount: Int { questions.filter { answer($0) != nil }.count }

    private func send() {
        var answers: [String: QuestionAnswers.Answer] = [:]
        for q in questions { if let a = answer(q) { answers[q.id] = a } }
        guard answers.count == questions.count else { return }
        Task { await model.answer(component, QuestionAnswers.encode(answers)) }
    }
}
