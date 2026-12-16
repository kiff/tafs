import SwiftUI

/// The email door's two answer settings, as Android and Linux draw them (design/door-switches-apple-mockup, frames 1 to 4):
/// "Answers any proven address" and "Sends its replies by itself", each a row of tafs cloud's title and line, its ⓘ and its
/// switch, drawn only when its words are whole. The switch shows the door as tafs cloud last answered: turning one on asks
/// Face ID in tafs cloud's `on_prompt` words, and a refusal or a cancel leaves it as it was.
struct DoorAnswerSettings: View {
    let door: TafsCloud.Door
    @ObservedObject var doors: DoorsModel

    var body: some View {
        if let proven = door.words?.provenSenders, proven.whole {
            row(proven, isOn: door.provenSenders == true, id: "proven") { on in
                await doors.setAnswers(door, provenSenders: on, reason: proven.onPrompt)
            }
        }
        if let replies = door.words?.replies, replies.whole {
            row(replies, isOn: door.replies == "auto", id: "replies") { on in
                await doors.setAnswers(door, replies: on ? "auto" : "ask", reason: replies.onPrompt)
            }
        }
    }

    private func row(_ words: TafsCloud.Door.SettingText, isOn: Bool, id: String, set: @escaping (Bool) async -> Void) -> some View {
        Panel {
            HStack(alignment: .top, spacing: 10) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(words.title).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(words.line).scaledFont(13).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 4)
                if let sheet = words.sheet { InfoSheetButton(sheet: sheet) }
                Toggle(isOn: Binding(get: { isOn }, set: { on in Task { await set(on) } })) { Text(words.title) }
                    .labelsHidden()
                    .disabled(doors.busy)
                    .accessibilityIdentifier("door.answers." + id)
            }
        }
    }
}
