import UIKit
import XCTest

/// A release's looks, one test per line of its notes: each signs in to the test account the runner names, reaches its line
/// on that account as a person would, and keeps its picture. A line whose picture doesn't show it is cut from the notes,
/// never said. They run only where the runner sets `LOOKS=1` (a look's own dispatch): every other run skips them, so an
/// ordinary UI test run never signs in to anything.
///
/// The sign-in is the app's own: the welcome's tick and Continue, then KIFF's page, where the test pastes the test account's
/// email and, on the page's next step, its password. KIFF makes the session there and binds this simulator's own keys
/// to it, as for anybody. Both come from the runner's environment (`LOOK_EMAIL`, `LOOK_PASSWORD`), never from a file or the
/// test's text. Both are pasted, never typed, since XCUITest keeps every typed string in the run's result; the password goes
/// only into the page's password field, no picture is kept of signing in, and neither value is printed. Each picture is of
/// the one element its line is about, never a whole screen. A run with either missing fails before the app opens. A page that asks for a code, or to check that a person
/// is there, stops the test: it is never gone round.
final class LooksUITests: TafsUITestCase {
    private var email = ""
    private var password = ""

    override func setUpWithError() throws {
        try XCTSkipUnless(ProcessInfo.processInfo.environment["LOOKS"] == "1", "only from a look's dispatch (LOOKS=1)")
        let env = ProcessInfo.processInfo.environment
        email = env["LOOK_EMAIL"] ?? ""
        password = env["LOOK_PASSWORD"] ?? ""
        guard !email.isEmpty, !password.isEmpty else {
            // Said without either value: whether each is there, and nothing else.
            XCTFail("a look needs LOOK_EMAIL and LOOK_PASSWORD from the runner (email \(email.isEmpty ? "missing" : "set"), password \(password.isEmpty ? "missing" : "set"))")
            throw XCTSkip("no test account to sign in with")
        }
    }

    /// NOW 4: a version's sheet describes what its yes signs in KIFF's lines. The taf the runner names (`LOOK_TAF`) has a
    /// version to install; its Install opens the sheet, and the picture is the look: KIFF's lines drawn, or the sheet saying
    /// that version can't be read.
    @MainActor
    func testVersionSheet() throws {
        let taf = ProcessInfo.processInfo.environment["LOOK_TAF"] ?? ""
        guard !taf.isEmpty else { throw XCTSkip("no taf named for the version sheet's look (LOOK_TAF)") }
        let app = signedIn()
        let tafs = app.buttons["bar.Tafs"]
        XCTAssertTrue(tafs.waitForExistence(timeout: 30), "the Tafs tab")
        tafs.tap()
        let row = app.descendants(matching: .any).matching(NSPredicate(format: "identifier == %@ AND label CONTAINS %@", "taf-row", taf)).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 60), "the taf the look names, on the account's list")
        keep("the taf on the list", row)
        row.tap()
        let install = app.buttons.matching(NSPredicate(format: "label == %@", "Install this version")).firstMatch
        var found = install.waitForExistence(timeout: 30)
        // The versions stand below the taf's page: scrolled to, a few times at most.
        for _ in 0..<6 where !found {
            app.swipeUp()
            found = install.waitForExistence(timeout: 3)
        }
        XCTAssertTrue(found, "a version of \(taf) to install")
        keep("the version to install", install)
        install.tap()
        let lines = app.descendants(matching: .any)["version.kiff-lines"]
        let refused = app.descendants(matching: .any)["version.not-installable"]
        XCTAssertTrue(waitForEither(lines, refused, timeout: 30), "the version's sheet, in KIFF's lines or saying it can't be read")
        keep("the version's sheet", lines.exists ? lines : refused)
        // Closed by its own Cancel: nothing is installed by a look.
        let cancel = app.buttons["Cancel"].firstMatch
        if cancel.waitForExistence(timeout: 10) { cancel.tap() }
    }

    /// NOW 11: a reply typed to Coach's question stays in Coach's chat, and Coach answers it there. A new conversation with
    /// the job the runner names (`LOOK_COACH_JOB`); once Coach has answered, the reply the runner names (`LOOK_COACH_REPLY`)
    /// is typed under it. The pictures are the look: the reply in the same chat, and Coach's answer after it, with no other
    /// screen opened.
    @MainActor
    func testCoachReply() throws {
        let env = ProcessInfo.processInfo.environment
        let job = env["LOOK_COACH_JOB"] ?? "", reply = env["LOOK_COACH_REPLY"] ?? ""
        guard !job.isEmpty, !reply.isEmpty else { throw XCTSkip("no job and reply named for Coach's look (LOOK_COACH_JOB, LOOK_COACH_REPLY)") }
        let app = signedIn()
        let coach = app.buttons["bar.Coach"]
        XCTAssertTrue(coach.waitForExistence(timeout: 30), "Coach in the bar")
        coach.tap()
        let fresh = app.buttons.matching(NSPredicate(format: "label == %@", "New conversation")).firstMatch
        if fresh.waitForExistence(timeout: 20) { fresh.tap() }
        let field = app.descendants(matching: .any)["chat-field"]
        XCTAssertTrue(field.waitForExistence(timeout: 30), "Coach's field")
        typeInto(field, text: job)
        app.buttons["chat-send"].tap()
        let answers = app.descendants(matching: .any).matching(identifier: "taf-message")
        XCTAssertTrue(answered(app, after: 0, timeout: 240), "Coach answers the job")
        keep("Coach's first answer", answers.element(boundBy: answers.count - 1))
        let before = answers.count
        typeInto(field, text: reply)
        app.buttons["chat-send"].tap()
        let mine = app.descendants(matching: .any).matching(identifier: "owner-message")
        let kept = mine.matching(NSPredicate(format: "label CONTAINS %@", reply)).firstMatch
        XCTAssertTrue(kept.waitForExistence(timeout: 30), "the reply, in Coach's chat")
        keep("the reply in Coach's chat", kept)
        XCTAssertTrue(answered(app, after: before, timeout: 240), "Coach answers the reply, in the same chat")
        XCTAssertTrue(field.exists, "still Coach's chat: no other screen opened")
        keep("Coach's answer to the reply", answers.element(boundBy: answers.count - 1))
    }

    /// 1.3.10: an answer typed right under a taf's question reaches that question. The taf the runner names
    /// (`LOOK_QUESTION_TAF`) holds a question its own run asked; the answer the runner names (`LOOK_QUESTION_ANSWER`) is typed
    /// in its chat. The pictures are the look: the question, the answer under it, and the taf going on from it in the same
    /// chat. With no such taf named, the line has nothing to be seen on, and it's cut.
    @MainActor
    func testTypedAnswer() throws {
        let env = ProcessInfo.processInfo.environment
        let taf = env["LOOK_QUESTION_TAF"] ?? "", answer = env["LOOK_QUESTION_ANSWER"] ?? ""
        guard !taf.isEmpty, !answer.isEmpty else { throw XCTSkip("no taf with an open question named (LOOK_QUESTION_TAF, LOOK_QUESTION_ANSWER)") }
        let app = signedIn()
        app.buttons["bar.Tafs"].tap()
        let row = app.descendants(matching: .any).matching(NSPredicate(format: "identifier == %@ AND label CONTAINS %@", "taf-row", taf)).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 60), "the taf with the open question, on the account's list")
        row.tap()
        let field = app.descendants(matching: .any)["chat-field"]
        XCTAssertTrue(field.waitForExistence(timeout: 30), "the taf's chat")
        let said = app.descendants(matching: .any).matching(identifier: "taf-message")
        XCTAssertTrue(said.firstMatch.waitForExistence(timeout: 30), "the taf's question in its chat")
        keep("the taf's question", said.element(boundBy: said.count - 1))
        let before = said.count
        typeInto(field, text: answer)
        app.buttons["chat-send"].tap()
        let mine = app.descendants(matching: .any).matching(identifier: "owner-message").matching(NSPredicate(format: "label CONTAINS %@", answer)).firstMatch
        XCTAssertTrue(mine.waitForExistence(timeout: 30), "the answer, under the question")
        keep("the answer under the question", mine)
        XCTAssertTrue(answered(app, after: before, timeout: 300), "the taf goes on from the answer, in its chat")
        keep("the taf going on from the answer", said.element(boundBy: said.count - 1))
    }

    /// 1.3.10: a card waiting to connect an app says which taf it's for, by tafs cloud's title ("Connect {app} to {taf}").
    /// A new conversation with the job the runner names (`LOOK_CONNECT_JOB`), one that needs an app the account hasn't
    /// connected; once Coach's card to connect it stands, its title is the look. The card is never tapped: nothing is
    /// connected or signed by a look.
    @MainActor
    func testConnectCardTitle() throws {
        let job = ProcessInfo.processInfo.environment["LOOK_CONNECT_JOB"] ?? ""
        guard !job.isEmpty else { throw XCTSkip("no job named that needs an app to connect (LOOK_CONNECT_JOB)") }
        let app = signedIn()
        let coach = app.buttons["bar.Coach"]
        XCTAssertTrue(coach.waitForExistence(timeout: 30), "Coach in the bar")
        coach.tap()
        let fresh = app.buttons.matching(NSPredicate(format: "label == %@", "New conversation")).firstMatch
        if fresh.waitForExistence(timeout: 20) { fresh.tap() }
        let field = app.descendants(matching: .any)["chat-field"]
        XCTAssertTrue(field.waitForExistence(timeout: 30), "Coach's field")
        typeInto(field, text: job)
        app.buttons["chat-send"].tap()
        let title = app.descendants(matching: .any)["approval.title"]
        XCTAssertTrue(title.waitForExistence(timeout: 300), "Coach's card to connect the app, with tafs cloud's title")
        keep("the connect card's title", title)
    }

    // MARK: Signing in

    /// The app, signed in to the test account through its own sign-in, on its first screen past the welcome's pages.
    @MainActor
    private func signedIn() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        launch(app)
        let tick = app.buttons["onboarding.tick"]
        XCTAssertTrue(tick.waitForExistence(timeout: 30), "the welcome's tick")
        tick.tap()
        app.buttons["onboarding.continue"].tap()

        // KIFF's page in the system's sheet, as K5UITests reaches it; iOS's own ask to open it is taken if it comes.
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let allow = springboard.alerts.firstMatch.buttons["Continue"]
        let page = XCUIApplication(bundleIdentifier: "com.apple.SafariViewService").webViews.firstMatch
        let started = Date()
        while !page.exists, Date().timeIntervalSince(started) < 60 {
            if allow.exists { allow.tap() }
            RunLoop.current.run(until: Date().addingTimeInterval(0.5))
        }
        XCTAssertTrue(page.exists, "KIFF's sign-in page, within 60 s of Continue")
        let emailField = page.textFields.firstMatch
        XCTAssertTrue(emailField.waitForExistence(timeout: 30), "KIFF's page has its email field")
        let sheet = XCUIApplication(bundleIdentifier: "com.apple.SafariViewService")
        paste(email, into: emailField, menu: sheet)
        tapControl(page, "continue")
        let passwordField = page.secureTextFields.firstMatch
        // No picture of the page is kept, here or anywhere before the signed-in screen.
        XCTAssertTrue(passwordField.waitForExistence(timeout: 30), "KIFF's page asks for the password next; anything else, a code or a check of a person among it, stops the look")
        paste(password, into: passwordField, menu: sheet)
        tapControl(page, "continue|sign in")

        // Past the pages the app shows once after a sign-in, by their own Next and Skip; a system ask (notifications) is
        // declined. No card is answered and nothing is approved on the way.
        let bar = app.buttons["bar.Tafs"]
        // The system's own words, not the app's: found by label, as `TafsUITestCase` finds springboard's buttons.
        let deny = springboard.alerts.firstMatch.buttons.matching(NSPredicate(format: "label == %@", "Don’t Allow")).firstMatch
        let signedInBy = Date()
        while !bar.exists, Date().timeIntervalSince(signedInBy) < 120 {
            if deny.exists { deny.tap() }
            for id in ["onboarding.skip", "onboarding.next"] where app.buttons[id].exists {
                app.buttons[id].tap()
                break
            }
            RunLoop.current.run(until: Date().addingTimeInterval(1))
        }
        // No picture of signing in: whatever stands when it doesn't finish can be the sign-in page, with the account's email.
        XCTAssertTrue(bar.exists, "signed in, on the app's own screens, within two minutes of the page")
        return app
    }

    /// Puts `value` (the account's email or its password) in `field` by the field's own Paste, never by `typeText`: XCUITest
    /// writes every typed string into the run's result and its log, and a paste records only the menu's tap. It stands on the
    /// simulator's pasteboard for that tap alone, and is taken off it right after, whatever happened.
    @MainActor
    private func paste(_ value: String, into field: XCUIElement, menu: XCUIApplication) {
        UIPasteboard.general.string = value
        defer { UIPasteboard.general.items = [] }
        field.tap()
        field.press(forDuration: 1.2)
        // The system's edit menu, in its own words, found by label.
        let paste = menu.menuItems.matching(NSPredicate(format: "label == %@", "Paste")).firstMatch
        XCTAssertTrue(paste.waitForExistence(timeout: 10), "the password field's own Paste")
        paste.tap()
    }

    /// Taps the page's first button or link whose words match `words`, in English as the look runs.
    @MainActor
    private func tapControl(_ page: XCUIElement, _ words: String) {
        let control = page.descendants(matching: .any).matching(NSPredicate(
            format: "(elementType == %d OR elementType == %d) AND label MATCHES[c] %@",
            XCUIElement.ElementType.button.rawValue, XCUIElement.ElementType.link.rawValue, "(\(words))")).firstMatch
        XCTAssertTrue(control.waitForExistence(timeout: 20), "KIFF's page has its \(words)")
        control.tap()
    }

    // MARK: Waiting and keeping

    /// Whether Coach has answered past the first `after` answers, with nothing of its answer still being written.
    @MainActor
    private func answered(_ app: XCUIApplication, after: Int, timeout: TimeInterval) -> Bool {
        let answers = app.descendants(matching: .any).matching(identifier: "taf-message")
        let streaming = app.descendants(matching: .any)["answer-streaming"]
        let started = Date()
        while Date().timeIntervalSince(started) < timeout {
            if answers.count > after, !streaming.exists { return true }
            RunLoop.current.run(until: Date().addingTimeInterval(1))
        }
        return false
    }

    /// Whether `a` or `b` comes within `timeout`.
    @MainActor
    private func waitForEither(_ a: XCUIElement, _ b: XCUIElement, timeout: TimeInterval) -> Bool {
        let started = Date()
        while Date().timeIntervalSince(started) < timeout {
            if a.exists || b.exists { return true }
            RunLoop.current.run(until: Date().addingTimeInterval(0.5))
        }
        return false
    }

    /// Keeps a picture of the one element a line is about, never the whole screen, so no picture shows what else is on the
    /// account (its email, a name, an address): the look's picture, taken only once the check before it has passed. Its name
    /// starts `look-`, in lower case with dashes, which is how the look's run tells its pictures from anything else.
    @MainActor
    private func keep(_ name: String, _ element: XCUIElement) {
        let attachment = XCTAttachment(screenshot: element.screenshot())
        attachment.name = Self.pictureName(name)
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    /// "the taf's versions" → "look-the-tafs-versions": `look-`, then the words in lower case, letters and digits alone,
    /// joined by single dashes.
    static func pictureName(_ words: String) -> String {
        let kept = words.lowercased().map { $0.isLetter || $0.isNumber ? $0 : " " }
        return "look-" + String(kept).split(separator: " ").joined(separator: "-")
    }
}
