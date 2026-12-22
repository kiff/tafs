package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.app.COACH_CHAT
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.model.CoachWords
import java.time.Instant
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What the owner wrote and didn't send stays with the app, per chat; and Coach starts on improving one taf. */
class DraftsTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val t0 = Instant.parse("2026-10-30T15:00:00Z")

  private fun reads() {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["members.manage","cards.manage"]}""")
    transport.answer(
      "GET /v1/home", 200,
      """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}},
          {"id":"taf_2","name":"Bills","kiff_agent":"bills-1","color":2,"state":"idle","card":{"ids":["c2"],"active":true}}],"others":[],"removing":[]}""",
    )
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{"refunds-1":{"use":true,"oversee":true,"manage":true},"bills-1":{"use":true}}}""")
  }

  private suspend fun model(): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return testModel(transport = transport, secrets = secrets, clock = { t0 }, start = false).also { it.restore() }
  }

  @Test fun eachChatsUnsentWordsStayWhileTheOwnerIsElsewhere() = runTest {
    reads()
    val m = model()
    m.setDraft(COACH_CHAT, "Set up refunds for")
    m.setDraft("refunds-1", "Refund order 1001")
    // Leaving Coach and the taf's chat changes nothing the app keeps.
    assertEquals("Set up refunds for", m.state.value.draft(COACH_CHAT))
    assertEquals("Refund order 1001", m.state.value.drafts["refunds-1"])
    // Sent or cleared: gone.
    m.setDraft("refunds-1", "")
    assertNull(m.state.value.drafts["refunds-1"])
  }

  /**
   * Coach's box belongs to the conversation it was typed in: a job handed to Coach and not sent stays with that conversation,
   * Improve on a taf opens with an empty box, and going back to the first finds the job again (fails when Coach keeps one box
   * for every conversation).
   */
  @Test fun coachsBoxIsKeptForEachConversation() = runTest {
    reads()
    val m = model()
    m.refresh()
    m.openCoachEmpty()
    m.setDraft(COACH_CHAT, "Chase my overdue invoices")
    m.improveTaf("refunds-1")
    assertEquals("another conversation opens with its own box", "", m.state.value.draft(COACH_CHAT))
    m.setDraft(COACH_CHAT, "Make the refunds stop at 50")
    m.openCoachEmpty()
    assertEquals("back to the first: the job is there", "Chase my overdue invoices", m.state.value.draft(COACH_CHAT))
    m.improveTaf("refunds-1")
    assertEquals("and the taf's own is kept too", "Make the refunds stop at 50", m.state.value.draft(COACH_CHAT))
    // A taf's own chat is one conversation, kept by its id as before.
    m.setDraft("refunds-1", "Refund order 1001")
    assertEquals("Refund order 1001", m.state.value.draft("refunds-1"))
  }

  @Test fun signingOutDropsTheDrafts() = runTest {
    reads()
    val m = model()
    m.setDraft(COACH_CHAT, "half a thought")
    m.signOut(tellKiff = false)
    assertTrue(m.state.value.drafts.isEmpty())
  }

  @Test fun coachStartsOnImprovingATafThisPersonManages() = runTest {
    reads()
    val m = model()
    m.refresh()
    // Only Refunds: Bills is used here, not managed.
    assertEquals(listOf("refunds-1"), CoachWords.improvable(m.state.value).map { it.id })
    m.improveTaf("refunds-1")
    assertEquals("refunds-1", m.state.value.coachImproving)
    assertTrue(m.state.value.coachFresh)
  }

  /**
   * Connected apps' Ask Coach, the guided way to connect an app: a new conversation with the app's line written
   * in over what was there, nothing sent; the sheet's own Ask Coach, about no app, writes nothing in. Fails when the app's line isn't written in
   * (plant: `askCoachToConnect` always opening it empty).
   */
  @Test fun connectedAppsAskCoachOpensANewConversationWithTheAppsLineWrittenIn() = runTest {
    reads()
    val m = model()
    // About no app (the sheet's own Ask Coach): a new conversation, nothing written in, as before.
    m.askCoachToConnect(null)
    assertEquals("", m.state.value.draft(COACH_CHAT))
    m.setDraft(COACH_CHAT, "something from before")
    m.askCoachToConnect("Stripe")
    assertEquals(bot.tafs.app.model.Words.Connect.Apps.askCoachFirstMessage("Stripe"), m.state.value.draft(COACH_CHAT))
    assertTrue(m.state.value.draft(COACH_CHAT).contains("Stripe"))
    assertTrue("nothing is sent", transport.requests.none { it.method == "POST" && it.url.contains("/messages") })
  }
}
