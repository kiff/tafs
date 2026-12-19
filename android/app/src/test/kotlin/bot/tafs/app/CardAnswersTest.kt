package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.app.COACH_CHAT
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.model.CoachWords
import java.time.Instant
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Coach's cards answered as data (docs/chat.md): the answer goes through tafs cloud's route, each card shows the answer the thread
 * holds in kiff/agents' words, and the run that goes on is followed until it ends, so Coach's next words show without leaving.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class CardAnswersTest {
  private val t0 = Instant.parse("2026-10-30T05:00:00Z")
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val conversation = "GET /v1/tafs/setup_1/conversation"

  private fun reads() {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["members.manage","cards.manage"]}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
    transport.answer("GET /v1/setup", 200, """{"setup":{"id":"setup_1","name":"Coach","kiff_agent":"setup-acme"},"tools":{"state":"given"}}""")
  }

  private fun TestScope.settle() = repeat(20) {
    testScheduler.advanceTimeBy(100)
    testScheduler.runCurrent()
  }

  private fun sse(vararg events: Pair<String, String>) = events.joinToString("\n") { (name, data) -> "event: $name\ndata: $data\n" }

  private suspend fun TestScope.model(): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return testModel(transport = transport, secrets = secrets, clock = { t0.plusMillis(currentTime) }, start = false, scope = backgroundScope)
      .also { it.restore() }
  }

  private fun shown(id: String, component: String, answer: String? = null) =
    """{"at":"2026-10-30T05:00:00Z","session":"s1","run":"r1","component":$component${answer?.let { ""","answer":$it""" } ?: ""}}"""

  private val cards = listOf(
    "c1" to """{"type":"confirm","id":"c1","title":"Use these rules?","options":[{"label":"Agree","value":"agree"}]}""",
    "q1" to """{"type":"questions","id":"q1","questions":[{"id":"cur","text":"Which currency?","options":[{"label":"Euro","value":"EUR"}]}]}""",
    "a1" to """{"type":"approval","id":"a1","title":"Connect Stripe","grant":"g1"}""",
    "s1" to """{"type":"sign_in","id":"s1","grant":"g1","service":"mcp.stripe.com"}""",
  )

  @Test fun everyCardTheThreadSaysIsAnsweredShowsItsAnswerAndNoneStaysOpen() = runTest {
    reads()
    val words = mapOf("c1" to "Agree", "q1" to "Which currency? Euro", "a1" to "Approved", "s1" to "Signed in")
    transport.answer(conversation, 200, """{"messages":[],"components":[${cards.joinToString(",") { (id, c) -> shown(id, c, """{"state":"answered","words":"${words[id]}"}""") }}]}""")
    val m = model()
    m.loadCoach()
    m.loadChat(COACH_CHAT)
    val read = m.state.value.coachComponents.associate { it.id to it.answer?.let(CoachWords::answered) }
    assertEquals(words, read)
    // The phone answered none of them: what shows is the thread's.
    assertTrue(transport.requests.none { it.url.contains("/components/") })
  }

  @Test fun anAnswerGoesAsDataThenTheCardShowsTheThreadsAnswer() = runTest {
    reads()
    val confirm = cards.first().second
    transport.answer(conversation, 200, """{"messages":[],"components":[${shown("c1", confirm)}]}""")
    transport.answer(conversation, 200, """{"messages":[],"components":[${shown("c1", confirm, """{"state":"answered","words":"Agree"}""")}]}""")
    transport.answer("POST /v1/tafs/setup_1/components/c1/answer", 200, """{"session":"s1","run":"r1","status":"running"}""")
    transport.answer("GET /v1/tafs/setup_1/runs/r1/stream", 200, sse("end" to """{"status":"COMPLETED","stop":"end_turn"}"""))
    val m = model()
    m.loadCoach()
    m.loadChat(COACH_CHAT)
    assertNull(m.state.value.coachComponents.single().answer)
    assertTrue(m.answerCard("confirm", "c1", "agree"))
    settle()
    assertEquals("""{"answer":"agree","session":"s1"}""", String(transport.requestsTo("POST /v1/tafs/setup_1/components/c1/answer").single().body!!))
    assertTrue("never the chat's text form", transport.requestsTo("POST /v1/tafs/setup_1/messages").isEmpty())
    assertEquals("Agree", m.state.value.coachComponents.single().answer?.let(CoachWords::answered))
    assertFalse(m.state.value.cardsAnswering.contains(CoachWords.cardKey("s1", "c1")))
    // The card answered here takes the pin in Coach's chat (docs/chat.md): its ref, as its row is keyed.
    assertEquals(m.state.value.coachComponents.single().ref, m.state.value.coachAnsweredCard)
    // A message sent to Coach takes the pin itself, as iOS sets it again on each send: the card answered before no longer does,
    // so Coach's chat drawn afresh later opens at its newest, never back at that card.
    m.sendChat("And one more thing", COACH_CHAT) {}
    settle()
    assertNull(m.state.value.coachAnsweredCard)
  }

  /**
   * An Agree to a rules notice served with KIFF's rows carries the digest of the rows drawn, so tafs cloud takes it over exactly
   * those, and a fresh planque read proof signed by this device, from which tafs cloud builds the rows again (docs/coach.md):
   * never the thread read's, which tafs cloud has already taken. Another answer, or an Agree over a notice with no rows, carries
   * neither. Fails when the digest or the proof isn't sent (plants: either dropped from `cloud.answerCard`).
   */
  @Test fun anAgreeOverKiffsRowsCarriesTheirDigest() = runTest {
    reads()
    transport.answer("GET /v1/me/devices", 200, """{"devices":[{"id":"dev_1","name":"tafs on Android phone","this_device":true}]}""")
    val notice = """{"type":"notice","id":"rules-1","text":"Here's what Refunds may do.","rules":[{"tool":"r","title":"Refunds"}],""" +
      """"cards":[{"id":"c-refund","rule":0,"lines":["May refund up to 5.00 EUR a call"]}],"rows_digest":"9f2c"}"""
    val confirm = """{"type":"confirm","id":"c1","agrees":"rules-1","options":[{"label":"Agree","value":"agree"},{"label":"Change something","value":"change"}]}"""
    val thread = """{"messages":[],"components":[${shown("rules-1", notice)},${shown("c1", confirm)}]}"""
    repeat(3) { transport.answer(conversation, 200, thread) }
    transport.answer("POST /v1/tafs/setup_1/components/c1/answer", 200, """{"session":"s1","run":"r1","status":"running"}""")
    transport.answer("GET /v1/tafs/setup_1/runs/r1/stream", 200, sse("end" to """{"status":"COMPLETED","stop":"end_turn"}"""))
    val m = model()
    m.loadCoach()
    m.loadChat(COACH_CHAT)
    assertTrue(m.answerCard("confirm", "c1", "agree"))
    settle()
    val agree = transport.requestsTo("POST /v1/tafs/setup_1/components/c1/answer").single()
    assertEquals("""{"answer":"agree","session":"s1","rows_digest":"9f2c"}""", String(agree.body!!))
    val proof = agree.headers["Planque-Device-Signature"]
    assertTrue("a planque read proof signed by this device: $proof", proof != null && proof.contains(",v1=") && proof.endsWith(",d=dev_1"))
    val reads = transport.requestsTo(conversation).mapNotNull { it.headers["Planque-Device-Signature"] }
    assertTrue("a fresh one, never the thread read's", reads.none { it == proof })
  }

  /**
   * A second tap on Agree while the first's planque proof is still being signed sends nothing: the card is answering from the first
   * tap on, so exactly one answer goes. Fails when the card is marked answering only after the proof (plant: move the
   * `cardsAnswering` update below `coachReadProof()`).
   */
  @Test fun aSecondTapOnAgreeWhileTheFirstsProofIsSignedSendsNothing() = runTest {
    reads()
    // The thread read in loadChat signs a read proof first: its devices read names no device, so nothing is cached and the
    // next devices read is Agree's own.
    transport.answer("GET /v1/me/devices", 200, """{"devices":[]}""")
    val notice = """{"type":"notice","id":"rules-1","text":"Here's what Refunds may do.","rules":[{"tool":"r","title":"Refunds"}],""" +
      """"cards":[{"id":"c-refund","rule":0,"lines":["May refund up to 5.00 EUR a call"]}],"rows_digest":"9f2c"}"""
    val confirm = """{"type":"confirm","id":"c1","agrees":"rules-1","options":[{"label":"Agree","value":"agree"},{"label":"Change something","value":"change"}]}"""
    val thread = """{"messages":[],"components":[${shown("rules-1", notice)},${shown("c1", confirm)}]}"""
    repeat(3) { transport.answer(conversation, 200, thread) }
    transport.answer("POST /v1/tafs/setup_1/components/c1/answer", 200, """{"session":"s1","run":"r1","status":"running"}""")
    transport.answer("GET /v1/tafs/setup_1/runs/r1/stream", 200, sse("end" to """{"status":"COMPLETED","stop":"end_turn"}"""))
    val m = model()
    m.loadCoach()
    m.loadChat(COACH_CHAT)
    // Agree's proof reads the devices: held, so the first tap is mid-proof when the second comes.
    val gate = transport.holdNext("GET /v1/me/devices")
    transport.answer("GET /v1/me/devices", 200, """{"devices":[{"id":"dev_1","name":"tafs on Android phone","this_device":true}]}""")
    val first = async { m.answerCard("confirm", "c1", "agree") }
    runCurrent()
    assertEquals("the first tap waits on its proof", 1, transport.holding.get())
    assertFalse("the second tap sends nothing", m.answerCard("confirm", "c1", "agree"))
    gate.complete(Unit)
    assertTrue(first.await())
    settle()
    assertEquals(1, transport.requestsTo("POST /v1/tafs/setup_1/components/c1/answer").size)
  }

  /** Change something agrees to nothing: it carries no digest and no proof. */
  @Test fun anotherAnswerOnTheRulesCardCarriesNoDigest() = runTest {
    reads()
    val notice = """{"type":"notice","id":"rules-1","text":"Lead-in.","rules":[{"tool":"r","title":"Refunds"}],""" +
      """"cards":[{"id":"c-refund","rule":0,"lines":["May refund"]}],"rows_digest":"9f2c"}"""
    val confirm = """{"type":"confirm","id":"c1","agrees":"rules-1","options":[{"label":"Agree","value":"agree"},{"label":"Change something","value":"change"}]}"""
    repeat(3) { transport.answer(conversation, 200, """{"messages":[],"components":[${shown("rules-1", notice)},${shown("c1", confirm)}]}""") }
    transport.answer("POST /v1/tafs/setup_1/components/c1/answer", 200, """{"session":"s1","run":"r1","status":"running"}""")
    transport.answer("GET /v1/tafs/setup_1/runs/r1/stream", 200, sse("end" to """{"status":"COMPLETED","stop":"end_turn"}"""))
    val m = model()
    m.loadCoach()
    m.loadChat(COACH_CHAT)
    assertTrue(m.answerCard("confirm", "c1", "change"))
    settle()
    val change = transport.requestsTo("POST /v1/tafs/setup_1/components/c1/answer").single()
    assertEquals("""{"answer":"change","session":"s1"}""", String(change.body!!))
    assertNull("no proof with an answer that agrees to nothing", change.headers["Planque-Device-Signature"])
  }

  @Test fun aNewConversationWithCoachLetsGoOfTheAnsweredCard() = runTest {
    reads()
    val confirm = cards.first().second
    transport.answer(conversation, 200, """{"messages":[],"components":[${shown("c1", confirm)}]}""")
    transport.answer(conversation, 200, """{"messages":[],"components":[${shown("c1", confirm, """{"state":"answered","words":"Agree"}""")}]}""")
    transport.answer("POST /v1/tafs/setup_1/components/c1/answer", 200, """{"session":"s1","run":"r1","status":"running"}""")
    transport.answer("GET /v1/tafs/setup_1/runs/r1/stream", 200, sse("end" to """{"status":"COMPLETED","stop":"end_turn"}"""))
    val m = model()
    m.loadCoach()
    m.loadChat(COACH_CHAT)
    assertTrue(m.answerCard("confirm", "c1", "agree"))
    settle()
    assertEquals(m.state.value.coachComponents.single().ref, m.state.value.coachAnsweredCard)
    // A new conversation starts with nothing pinned: the old thread's card isn't in it.
    m.newCoachChat()
    assertNull(m.state.value.coachAnsweredCard)
  }

  @Test fun anAnswerTafsCloudTookNeverLeavesTheCardSendingEvenIfTheThreadCantBeRead() = runTest {
    reads()
    val signIn = cards[3].second
    transport.answer(conversation, 200, """{"messages":[],"components":[${shown("s1", signIn)}]}""")
    transport.answer(conversation, 503, """{"error":"later"}""")
    transport.answer("POST /v1/tafs/setup_1/components/s1/answer", 200, """{"session":"s1","run":"r1","status":"running"}""")
    val m = model()
    m.loadCoach()
    m.loadChat(COACH_CHAT)
    assertTrue(m.answerCard("sign_in", "s1", "signed in"))
    // Taken: not "Sending your answer…", and not open again, though the thread hasn't the answer yet.
    assertFalse(m.state.value.cardsAnswering.contains(CoachWords.cardKey("s1", "s1")))
    assertTrue(m.state.value.cardsTaken.contains(CoachWords.cardKey("s1", "s1")))
    assertNull(m.state.value.coachComponents.single().answer)
  }

  @Test fun aCardTakenInOneConversationIsntAnsweredInTheNextWithTheSameId() = runTest {
    reads()
    val signIn = cards[3].second
    transport.answer(conversation, 200, """{"messages":[],"components":[${shown("s1", signIn)}]}""")
    transport.answer(conversation, 503, """{"error":"later"}""")
    transport.answer("POST /v1/tafs/setup_1/components/s1/answer", 200, """{"session":"s1","run":"r1","status":"running"}""")
    val m = model()
    m.loadCoach()
    m.loadChat(COACH_CHAT)
    assertTrue(m.answerCard("sign_in", "s1", "signed in"))
    assertTrue(m.state.value.cardsTaken.contains(CoachWords.cardKey("s1", "s1")))
    // Coach uses the same card id in a new conversation: that card waits for its own answer.
    assertFalse(m.state.value.cardsTaken.contains(CoachWords.cardKey("s2", "s1")))
  }

  @Test fun aTakenCardIsTheThreadsOnceItHoldsTheAnswer() = runTest {
    reads()
    val confirm = cards.first().second
    transport.answer(conversation, 200, """{"messages":[],"components":[${shown("c1", confirm)}]}""")
    transport.answer(conversation, 200, """{"messages":[],"components":[${shown("c1", confirm, """{"state":"answered","words":"Agree"}""")}]}""")
    transport.answer("POST /v1/tafs/setup_1/components/c1/answer", 200, """{"session":"s1","run":"r1","status":"running"}""")
    transport.answer("GET /v1/tafs/setup_1/runs/r1/stream", 200, sse("end" to """{"status":"COMPLETED","stop":"end_turn"}"""))
    val m = model()
    m.loadCoach()
    m.loadChat(COACH_CHAT)
    assertTrue(m.answerCard("confirm", "c1", "agree"))
    settle()
    assertEquals("Agree", m.state.value.coachComponents.single().answer?.let(CoachWords::answered))
    assertTrue(m.state.value.cardsTaken.isEmpty())
  }

  @Test fun aCardCoachSendsAgainUnderTheSameIdIsOpenToAnswerNotTaken() = runTest {
    reads()
    val confirm = cards.first().second
    // The rules changed after the owner agreed: Coach asks again with the same card id, unanswered, with its new words.
    val again = """{"type":"confirm","id":"c1","title":"Use these updated rules?","options":[{"label":"Agree","value":"agree"}]}"""
    transport.answer(conversation, 200, """{"messages":[],"components":[${shown("c1", confirm)}]}""")
    transport.answer(conversation, 200, """{"messages":[],"components":[{"at":"2026-10-30T05:05:00Z","session":"s1","run":"r2","component":$again}]}""")
    transport.answer("POST /v1/tafs/setup_1/components/c1/answer", 200, """{"session":"s1","run":"r1","status":"running"}""")
    transport.answer("GET /v1/tafs/setup_1/runs/r1/stream", 200, sse("end" to """{"status":"COMPLETED","stop":"end_turn"}"""))
    val m = model()
    m.loadCoach()
    m.loadChat(COACH_CHAT)
    assertTrue(m.answerCard("confirm", "c1", "agree"))
    settle()
    val card = m.state.value.coachComponents.single()
    assertEquals("Use these updated rules?", card.component.title)
    assertNull(card.answer)
    assertFalse("a card sent again with new words waits for its own answer, not drawn as taken", m.state.value.cardsTaken.contains(card.ref))
  }

  @Test fun aQuestionsCardsAnswerGoesAsItsJson() = runTest {
    reads()
    transport.answer(conversation, 200, """{"messages":[],"components":[${shown("q1", cards[1].second)}]}""")
    transport.answer("POST /v1/tafs/setup_1/components/q1/answer", 200, """{"session":"s1","run":"r1","status":"running"}""")
    val m = model()
    m.loadCoach()
    m.loadChat(COACH_CHAT)
    m.answerCard("questions", "q1", """{"cur":{"value":"EUR"}}""")
    assertEquals("""{"answer":{"cur":{"value":"EUR"}},"session":"s1"}""", String(transport.requestsTo("POST /v1/tafs/setup_1/components/q1/answer").single().body!!))
  }

  /**
   * A card refused as no longer waiting (409) is read again. Still shown waiting, it says its answer wasn't sent, never a silent
   * return to its buttons (7 Dec: a sign-in that worked left its card on "Sign in" with nothing said). Fails when a 409 says
   * nothing (plant: the `gone` branch in `answerCard` removed).
   */
  @Test fun aCardThatNoLongerWaitsIsReadAgainAndOneStillShownWaitingSaysItWasntSent() = runTest {
    reads()
    val confirm = cards.first().second
    transport.answer(conversation, 200, """{"messages":[],"components":[${shown("c1", confirm)}]}""")
    transport.answer("POST /v1/tafs/setup_1/components/c1/answer", 409, """{"error":"the card doesn't wait for an answer any more: read the conversation"}""")
    transport.answer("POST /v1/tafs/setup_1/components/c1/answer", 503, """{"error":"kiff/agents is down"}""")
    val m = model()
    m.loadCoach()
    m.loadChat(COACH_CHAT)
    val reads = transport.requestsTo(conversation).size
    assertFalse(m.answerCard("confirm", "c1", "agree"))
    assertTrue(transport.requestsTo(conversation).size > reads)
    assertTrue(m.state.value.cardErrors[CoachWords.cardKey("s1", "c1")].orEmpty().startsWith("Your answer wasn't sent."))
    assertFalse(m.answerCard("confirm", "c1", "agree"))
    assertEquals("Your answer wasn't sent. " + bot.tafs.app.model.ErrorWords.DOWN, m.state.value.cardErrors[CoachWords.cardKey("s1", "c1")])
  }

  /** A 409 whose card the thread read again shows answered says nothing: the card shows its own answer. */
  @Test fun aCardThatNoLongerWaitsAndShowsItsAnswerSaysNothingMore() = runTest {
    reads()
    val confirm = cards.first().second
    transport.answer(conversation, 200, """{"messages":[],"components":[${shown("c1", confirm)}]}""")
    val answered = shown("c1", confirm, """{"state":"answered","words":"Agree","answer":"agree"}""")
    transport.answer("POST /v1/tafs/setup_1/components/c1/answer", 409, """{"error":"the card doesn't wait for an answer any more: read the conversation"}""")
    val m = model()
    m.loadCoach()
    m.loadChat(COACH_CHAT)
    transport.answer(conversation, 200, """{"messages":[],"components":[$answered]}""")
    assertFalse(m.answerCard("confirm", "c1", "agree"))
    assertNull(m.state.value.cardErrors[CoachWords.cardKey("s1", "c1")])
  }

  @Test fun afterTheCardsApprovalCoachsRunIsFollowedToItsEndAndItsNextWordsShow() = runTest {
    reads()
    val approval = cards[2].second
    transport.answer(conversation, 200, """{"messages":[],"components":[${shown("a1", approval)}]}""")
    transport.answer(
      conversation, 200,
      """{"messages":[{"at":"2026-10-30T05:01:00Z","from":"taf","kind":"message","text":"Refunds 5 is set up.","session":"s1"}],"components":[${shown("a1", approval, """{"state":"answered","words":"Approved"}""")}]}""",
    )
    transport.answer("POST /v1/tafs/setup_1/components/a1/answer", 200, """{"session":"s1","run":"r1","status":"running"}""")
    transport.answer("GET /v1/tafs/setup_1/runs/r1/stream", 200, sse(
      "activity" to """{"tool":"show","call_id":"k1"}""",
      "said" to "{}",
      "end" to """{"status":"COMPLETED","stop":"end_turn"}""",
    ))
    val m = model()
    m.loadCoach()
    m.loadChat(COACH_CHAT)
    m.answerCard("approval", "a1", "approved")
    settle()
    // The view leaves "Thinking…" without the owner leaving it: the run ended, and the thread has Coach's words.
    assertEquals(1, transport.requestsTo("GET /v1/tafs/setup_1/runs/r1/stream").size)
    assertNull(m.state.value.chatLive[COACH_CHAT])
    assertNull(m.state.value.chatAwaiting[COACH_CHAT])
    assertTrue(m.state.value.chats[COACH_CHAT].orEmpty().any { it.text == "Refunds 5 is set up." })
  }

  @Test fun aRunPausedOnAResultIsFollowedUntilTafsCloudAnswersItAndCoachsLastWordsShow() = runTest {
    reads()
    val approval = cards[2].second
    val result = """{"type":"result","id":"r1","taf":{"improves":"taf_9","agent":"refunds-1","name":"Refunds"}}"""
    val approved = shown("a1", approval, """{"state":"answered","words":"Approved"}""")
    transport.answer(conversation, 200, """{"messages":[],"components":[${shown("a1", approval)}]}""")
    transport.answer("POST /v1/tafs/setup_1/components/a1/answer", 200, """{"session":"s1","run":"r1","status":"running"}""")
    transport.answer("GET /v1/tafs/setup_1/runs/r1/stream", 200, sse(
      "component" to "{}",
      "end" to """{"status":"PAUSED","stop":"waiting"}""",
    ))
    val m = model()
    m.loadCoach()
    m.loadChat(COACH_CHAT)
    // The stream ends on the result, paused: tafs cloud hasn't made the version yet, and nothing is at work.
    transport.answer(conversation, 200, """{"messages":[],"components":[$approved,${shown("r1", result)}]}""")
    m.answerCard("approval", "a1", "approved")
    settle()
    // Then it answers the result, the run goes on, and Coach closes, with no stream open.
    transport.answer(
      conversation, 200,
      """{"messages":[{"at":"2026-10-30T05:02:00Z","from":"taf","kind":"message","text":"Version 2 is ready to try.","session":"s1"}],"components":[$approved,${shown("r1", result, """{"state":"answered","words":"Version 2","outcome":{"version":2}}""")}]}""",
    )
    testScheduler.advanceTimeBy(AppModel.CHAT_POLL_MS * 3)
    testScheduler.runCurrent()
    // The open screen shows Coach's last words without being left, and nothing is at work.
    assertTrue(m.state.value.chats[COACH_CHAT].orEmpty().any { it.text == "Version 2 is ready to try." })
    assertNull(m.state.value.chatWorking[COACH_CHAT])
  }
}
