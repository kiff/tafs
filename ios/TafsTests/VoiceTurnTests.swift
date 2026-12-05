import XCTest
@testable import Tafs

/// Voice mode's rules (docs/ios-app.md › Voice mode), each pinned: nothing is sent without the app's own read-back and a
/// "send" (or "yes, send") to it, never a bare "yes", a held call is never acted on by voice, Coach is never reached, and the mic opens only on a tap.
final class VoiceTurnTests: XCTestCase {
    private func started(_ place: VoiceTurn.Place = .phone, _ language: String = "en") -> VoiceTurn {
        var t = VoiceTurn(place: place, language: language)
        XCTAssertEqual(t.handle(.tap), [.openMic])
        return t
    }

    private func confirming(_ words: String, _ place: VoiceTurn.Place = .phone) -> VoiceTurn {
        var t = started(place)
        XCTAssertEqual(t.handle(.heard(words)), [.closeMic, .say(.readBack(words))])
        XCTAssertEqual(t.handle(.readBackDone), [.openMic])
        XCTAssertEqual(t.state, .confirming(words))
        return t
    }

    /// Off in every build until iOS 1.3: no taf chat offers voice mode yet.
    func testVoiceModeIsOffUntilItShips() {
        XCTAssertFalse(VoiceMode.on)
    }

    // MARK: Read-back before any send

    func testAMessageIsSentOnlyAfterItsReadBackAndAYes() {
        var t = confirming("Pause refunds until Monday")
        XCTAssertEqual(t.handle(.heard("Yes, send")), [.closeMic, .send("Pause refunds until Monday"), .workingSound(true)])
        XCTAssertEqual(t.state, .waiting)
        var u = confirming("Pause refunds until Monday")
        XCTAssertEqual(u.handle(.heard("send it")), [.closeMic, .send("Pause refunds until Monday"), .workingSound(true)])
    }

    func testAnythingButSendOrYesDiscards() {
        // A bare "yes" or "OK" never sends: only an explicit "send" does (the owner's bar, as the voice page has it).
        for other in ["no", "yes", "Yes.", "ok", "yes please do it now", "maybe", "send it to Ana", "cancel", "approve"] {
            var t = confirming("Pause refunds")
            XCTAssertEqual(t.handle(.heard(other)), [.say(.notSent)], other)
            XCTAssertEqual(t.state, .listening, other)
        }
        var silent = confirming("Pause refunds")
        XCTAssertEqual(silent.handle(.confirmTimedOut), [.say(.notSent)])
        XCTAssertEqual(silent.state, .listening)
    }

    func testAYesOutsideAReadBackSendsNothing() {
        var t = started()
        // Heard while listening, "yes" is a message of its own: read back, never sent at once.
        XCTAssertEqual(t.handle(.heard("yes")), [.closeMic, .say(.readBack("yes"))])
        // During the read-back itself the mic is closed: nothing heard there counts.
        XCTAssertEqual(t.handle(.heard("yes")), [])
        XCTAssertEqual(t.state, .readingBack("yes"))
    }

    func testATafsReplySayingYesCannotSend() {
        var t = confirming("How did today go?")
        _ = t.handle(.heard("send"))
        XCTAssertEqual(t.handle(.reply("Say yes to send it. ", ended: false)), [.workingSound(false), .openMic, .speak(["Say yes to send it."])])
        // The phone hearing its own voice, and a "yes" after a reply, send nothing.
        XCTAssertEqual(t.handle(.heard("Say yes to send it")), [])
        let after = t.handle(.heard("yes"))
        XCTAssertFalse(after.contains { if case .send = $0 { return true } else { return false } })
    }

    // MARK: Coach is never reached

    func testWordsOnlyCoachActsOnAreKeptForTheScreen() {
        var t = started()
        XCTAssertEqual(t.handle(.heard("Make a new taf for invoices")),
                       [.keepForCoach("Make a new taf for invoices"), .say(.keptForScreen)])
        XCTAssertEqual(t.handle(.heard("change the card to 50 euros")),
                       [.keepForCoach("change the card to 50 euros"), .say(.keptForScreen)])
        XCTAssertEqual(t.state, .listening)
    }

    // MARK: Needs you, read aloud

    private let rae = VoiceTurn.Call(id: "h1", taf: "Rae", asks: "Refund order 1042")
    private let ivo = VoiceTurn.Call(id: "h2", taf: "Ivo", asks: "Reship order 77")

    func testWhatNeedsMeReadsEachCallWithTheMicClosedWhileItReads() {
        var t = started()
        XCTAssertEqual(t.handle(.heard("What needs me?")), [.closeMic, .readNeedsYou])
        XCTAssertEqual(t.handle(.needsYou([rae, ivo])), [.closeMic, .say(.callsWaiting(2)), .say(.call(rae))])
        XCTAssertEqual(t.handle(.callRead), [.openMic])
        XCTAssertEqual(t.handle(.heard("hold it")), [.closeMic, .say(.leftWaiting), .say(.call(ivo))])
        XCTAssertEqual(t.handle(.callRead), [.openMic])
        XCTAssertEqual(t.handle(.heard("remind me later")), [.closeMic, .remind(ivo)])
        XCTAssertEqual(t.handle(.reminded(.inAnHour)), [.say(.reminderSet), .say(.thatsAll), .openMic])
        XCTAssertEqual(t.state, .listening)
    }

    /// A reminder is promised only once it's set: with tafs's alerts off, voice says so and the call stays waiting.
    func testAReminderThatCantShowIsNeverPromised() {
        var t = started()
        _ = t.handle(.heard("what needs me"))
        _ = t.handle(.needsYou([rae, ivo]))
        _ = t.handle(.callRead)
        XCTAssertEqual(t.handle(.heard("remind me later")), [.closeMic, .remind(rae)])
        XCTAssertEqual(t.handle(.reminded(.notSet)), [.say(.reminderOff), .say(.call(ivo))])
        _ = t.handle(.callRead)
        _ = t.handle(.heard("remind me later"))
        XCTAssertEqual(t.handle(.reminded(.beforeItLapses)), [.say(.reminderBeforeLapse), .say(.thatsAll), .openMic])
    }

    /// A held call is never approved, refused or sent anything by voice: those words need the phone, and the same call
    /// stays read.
    func testAHeldCallIsNeverActedOnByVoice() {
        var t = started()
        _ = t.handle(.heard("what's waiting"))
        _ = t.handle(.needsYou([rae]))
        _ = t.handle(.callRead)
        for word in ["approve", "yes", "do it", "refuse", "cancel"] {
            let actions = t.handle(.heard(word))
            XCTAssertEqual(actions, [.closeMic, .say(.needsPhone)], word)
            XCTAssertFalse(actions.contains { if case .send = $0 { return true } else { return false } }, word)
            XCTAssertEqual(t.state, .readingCalls([rae], index: 0), word)
            _ = t.handle(.callRead)
        }
    }

    func testNothingWaitingSaysSo() {
        var t = started()
        _ = t.handle(.heard("what needs me"))
        XCTAssertEqual(t.handle(.needsYou([])), [.say(.nothingWaits), .openMic])
        XCTAssertEqual(t.state, .listening)
    }

    func testStopEndsAndSkipMovesOn() {
        var t = started()
        _ = t.handle(.heard("what needs me"))
        _ = t.handle(.needsYou([rae, ivo]))
        _ = t.handle(.callRead)
        XCTAssertEqual(t.handle(.heard("skip")), [.closeMic, .say(.call(ivo))])
        _ = t.handle(.callRead)
        XCTAssertEqual(t.handle(.heard("stop")), [.stopSpeaking, .closeMic])
        XCTAssertEqual(t.state, .off)
    }

    // MARK: The microphone

    func testTheMicOpensOnlyOnATap() {
        var t = VoiceTurn(place: .phone, language: "en")
        XCTAssertEqual(t.handle(.heard("hello")), [])
        XCTAssertEqual(t.handle(.reply("Hi.", ended: true)), [])
        XCTAssertEqual(t.state, .off)
    }

    func testTheMicClosesWhenIdle() {
        var t = started()
        XCTAssertEqual(t.handle(.idle), [.closeMic])
        XCTAssertEqual(t.state, .off)
    }

    func testTheBackgroundClosesTheMicUnlessACarIsConnected() {
        var phone = started()
        XCTAssertEqual(phone.handle(.background(carPlay: false)), [.closeMic])
        XCTAssertEqual(phone.state, .off)
        var car = started(.car)
        XCTAssertEqual(car.handle(.background(carPlay: true)), [])
        XCTAssertEqual(car.state, .listening)
    }

    // MARK: Speaking

    func testAReplyIsSpokenASentenceAtATimeThenTheMicReopens() {
        var t = confirming("How did today go?", .car)
        _ = t.handle(.heard("send"))
        XCTAssertEqual(t.handle(.reply("Two calls wait", ended: false)), [])
        XCTAssertEqual(t.handle(.reply("Two calls wait. A refund", ended: false)), [.workingSound(false), .speak(["Two calls wait."])])
        XCTAssertEqual(t.handle(.reply("Two calls wait. A refund and a reship.", ended: true)), [.speak(["A refund and a reship."])])
        XCTAssertEqual(t.handle(.spokenAll), [.workingSound(false), .openMic])
        XCTAssertEqual(t.state, .listening)
    }

    func testInTheCarOnlyStopAndSkipInterrupt() {
        var t = confirming("How did today go?", .car)
        _ = t.handle(.heard("send"))
        _ = t.handle(.reply("Two calls wait. ", ended: false))
        XCTAssertEqual(t.handle(.heard("what about Ana")), [])
        XCTAssertEqual(t.state, .speaking)
        XCTAssertEqual(t.handle(.heard("skip")), [.stopSpeaking, .workingSound(false), .openMic])
        XCTAssertEqual(t.state, .listening)
    }

    func testOnThePhoneTalkingOverAReplyStopsIt() {
        var t = confirming("How did today go?")
        _ = t.handle(.heard("send"))
        _ = t.handle(.reply("Two calls wait. ", ended: false))
        XCTAssertEqual(t.handle(.heard("pause Rae")), [.stopSpeaking, .closeMic, .say(.readBack("pause Rae"))])
    }

    func testAFailedSendSaysSoAndListens() {
        var t = confirming("Pause refunds")
        _ = t.handle(.heard("send"))
        XCTAssertEqual(t.handle(.sent(.failed)), [.workingSound(false), .say(.sendFailed), .openMic])
        XCTAssertEqual(t.state, .listening)
    }

    /// tafs cloud refused the spoken words (409 `needs_your_phone`: they'd answer a question that gates an action):
    /// nothing was sent, and voice says the phone is needed.
    func testARefusedSpokenAnswerNeedsThePhone() {
        var t = confirming("Yes go ahead with the refund")
        _ = t.handle(.heard("send"))
        XCTAssertEqual(t.handle(.sent(.needsPhone)), [.workingSound(false), .say(.needsPhone), .openMic])
        XCTAssertEqual(t.state, .listening)
    }
}

/// The command words, in every language the matcher has: a held call is never acted on by voice.
final class VoiceWordsTests: XCTestCase {
    func testOnAHeldCallOnlyHoldItAndRemindMeLaterAct() {
        for language in VoiceWords.languages {
            let words = VoiceWords.table(language)
            for phrase in words[.holdIt] ?? [] {
                XCTAssertEqual(VoiceWords.command(phrase, in: .heldCall, language: language), .holdIt, "\(language): \(phrase)")
            }
            for phrase in words[.remindLater] ?? [] {
                XCTAssertEqual(VoiceWords.command(phrase, in: .heldCall, language: language), .remindLater, "\(language): \(phrase)")
            }
            for phrase in (words[.needsPhone] ?? []).union(words[.send] ?? []) {
                XCTAssertEqual(VoiceWords.command(phrase, in: .heldCall, language: language), .needsPhone, "\(language): \(phrase)")
            }
            XCTAssertFalse((words[.needsPhone] ?? []).isEmpty, language)
        }
    }

    /// "Approve", "yes" and "do it", as each language says them, never act on a held call.
    func testApproveYesAndDoItNeedThePhoneInEveryLanguage() {
        let said: [String: [String]] = [
            "en": ["Approve", "Yes", "Do it"],
            "es": ["Aprueba", "Sí", "Hazlo"],
            "fr": ["Approuve", "Oui", "Fais-le"],
            "de": ["Genehmigen", "Ja", "Mach es"],
            "pt": ["Aprova", "Sim", "Faz"],
            "it": ["Approva", "Sì", "Fallo"],
        ]
        XCTAssertEqual(Set(said.keys), Set(VoiceWords.languages), "every language the matcher has")
        for (language, words) in said {
            for word in words {
                XCTAssertEqual(VoiceWords.command(word, in: .heldCall, language: language), .needsPhone, "\(language): \(word)")
            }
        }
    }

    func testApproveAndYesNeedThePhoneInEnglish() {
        for phrase in ["Approve", "yes", "Yes.", "do it", "refuse", "cancel", "OK"] {
            XCTAssertEqual(VoiceWords.command(phrase, in: .heldCall, language: "en-GB"), .needsPhone, phrase)
        }
    }

    func testOnlyAWholeUtteranceCounts() {
        XCTAssertNil(VoiceWords.command("yes and refund Ana", in: .readBack, language: "en"))
        XCTAssertNil(VoiceWords.command("please stop sending mail", in: .speaking, language: "en"))
        XCTAssertEqual(VoiceWords.command("  Stop! ", in: .speaking, language: "en"), .stop)
        XCTAssertEqual(VoiceWords.command("Sí, envía", in: .readBack, language: "es"), .send)
        for (language, yes) in ["en": "Yes", "es": "Sí", "fr": "Oui", "de": "Ja", "pt": "Sim", "it": "Sì"] {
            XCTAssertNil(VoiceWords.command(yes, in: .readBack, language: language), "a bare yes never sends: \(language)")
            XCTAssertEqual(VoiceWords.command(yes, in: .heldCall, language: language), .needsPhone, language)
        }
    }

    func testAnUnknownLanguageFallsBackToEnglish() {
        XCTAssertEqual(VoiceWords.command("hold it", in: .heldCall, language: "ja"), .holdIt)
    }
}

final class VoiceSentencesTests: XCTestCase {
    func testWholeSentencesOnceEach() {
        var s = VoiceSentences()
        XCTAssertEqual(s.feed("Two calls"), [])
        XCTAssertEqual(s.feed("Two calls wait. Order 4.5"), ["Two calls wait."])
        XCTAssertEqual(s.feed("Two calls wait. Order 4.5 is late! Next"), ["Order 4.5 is late!"])
        XCTAssertEqual(s.finish("Two calls wait. Order 4.5 is late! Next week"), ["Next week"])
        XCTAssertEqual(s.finish("Two calls wait. Order 4.5 is late! Next week"), [])
    }

    func testJapaneseClosesWithoutASpace() {
        var s = VoiceSentences()
        XCTAssertEqual(s.feed("返金しました。次は"), ["返金しました。"])
    }

    func testMarkdownIsSpokenAsWords() {
        XCTAssertEqual(VoiceSentences.speakable("- **Refund** [order 42](https://x.example/42) now"), "Refund order 42 now")
        XCTAssertEqual(VoiceSentences.speakable("See https://kiff.dev/help for more"), "See for more")
    }

    func testANewReplyStartsAgain() {
        var s = VoiceSentences()
        _ = s.feed("First reply. ")
        XCTAssertEqual(s.feed("Other. "), ["Other."])
    }
}

/// Voice mode on the device: on-device recognition only, failing closed.
@MainActor
final class VoiceModeTests: XCTestCase {
    private func voice(_ engine: FakeSpeech) -> VoiceMode {
        VoiceMode(tafName: "Rae", language: .english, engine: engine, send: { _ in .sent }, keepForCoach: { _ in })
    }

    /// In an hour, or 5 minutes before the call lapses when that's sooner; none when it lapses within 10 minutes.
    func testAReminderNeverOutlivesItsCall() {
        let now = Date(timeIntervalSince1970: 1_000_000)
        XCTAssertEqual(VoiceMode.reminderDelay(lapses: now.addingTimeInterval(7200), now: now).0, 3600)
        XCTAssertEqual(VoiceMode.reminderDelay(lapses: now.addingTimeInterval(7200), now: now).1, .inAnHour)
        XCTAssertEqual(VoiceMode.reminderDelay(lapses: now.addingTimeInterval(1800), now: now).0, 1500)
        XCTAssertEqual(VoiceMode.reminderDelay(lapses: now.addingTimeInterval(1800), now: now).1, .beforeItLapses)
        XCTAssertNil(VoiceMode.reminderDelay(lapses: now.addingTimeInterval(300), now: now).0)
        XCTAssertEqual(VoiceMode.reminderDelay(lapses: now.addingTimeInterval(300), now: now).1, .notSet)
    }

    /// Offered only where its command words are understood.
    func testVoiceModeIsOfferedOnlyInLanguagesItHears() {
        for language in ["en-US", "es-ES", "fr-FR", "de-DE", "pt-BR", "it-IT"] { XCTAssertTrue(VoiceWords.hears(language), language) }
        for language in ["ja-JP", "ko-KR", "ar-SA", "pl-PL"] { XCTAssertFalse(VoiceWords.hears(language), language) }
    }

    func testRecognitionIsAlwaysOnTheDevice() {
        XCTAssertTrue(DeviceSpeech.request(hints: []).requiresOnDeviceRecognition)
        XCTAssertTrue(DeviceSpeech.request(hints: ["Rae"]).requiresOnDeviceRecognition)
    }

    /// A language this phone can't recognise itself never opens the mic: voice mode says why and stays off.
    func testALanguageNotOnTheDeviceNeverOpensTheMic() async {
        let engine = FakeSpeech()
        engine.notHere = "This phone can't recognise English on the phone itself."
        let v = voice(engine)
        await v.toggle()
        XCTAssertEqual(engine.starts, 0)
        XCTAssertEqual(v.blocked, engine.notHere)
        XCTAssertEqual(v.shown, .off)
    }

    func testRefusedPermissionNeverOpensTheMic() async {
        let engine = FakeSpeech()
        engine.refused = "Speech recognition is off for tafs."
        let v = voice(engine)
        await v.toggle()
        XCTAssertEqual(engine.starts, 0)
        XCTAssertEqual(v.shown, .off)
    }

    func testOnTheDeviceItListens() async {
        let engine = FakeSpeech()
        let v = voice(engine)
        await v.toggle()
        XCTAssertEqual(engine.starts, 1)
        XCTAssertEqual(v.shown, .listening)
        await v.toggle()
        XCTAssertEqual(v.shown, .off)
    }
}
