package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.app.COACH_CHAT
import bot.tafs.app.kiff.InMemorySecretStore
import java.time.Instant
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * With no internet (design/no-internet-mockup): what's sent waits in its chat, in memory only, and goes once, in order, when the
 * phone is back online; Don't send puts it back in the box; it never goes for another account. A fake tafs cloud stands in.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class NoInternetTest {
  private val t0 = Instant.parse("2026-12-30T09:00:00Z")
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val messages = "POST /v1/tafs/taf_1/messages"
  private val taf = "refunds-1"

  private fun reads() {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme"}""")
    transport.answer(
      "GET /v1/home", 200,
      """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""",
    )
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/tafs/taf_1/conversation", 200, """{"messages":[]}""")
    transport.answer(messages, 200, """{"session":"s1","new_session":false}""")
  }

  private suspend fun TestScope.model(): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return testModel(transport = transport, secrets = secrets, clock = { t0.plusMillis(currentTime) }, start = false, scope = backgroundScope)
      .also { it.restore() }
  }

  private fun TestScope.settle() = repeat(30) {
    testScheduler.advanceTimeBy(100)
    testScheduler.runCurrent()
  }

  private fun sentTexts() = transport.requestsTo(messages).map { bot.tafs.app.kiff.KiffClient.json.parseToJsonElement(String(it.body!!)).jsonObject.getValue("text").jsonPrimitive.content }

  @Test fun aMessageSentWithNoInternetWaitsInItsChatAndNothingIsSent() = runTest {
    reads()
    val m = model()
    m.networkChanged(false)
    assertTrue(m.offline.value)
    var back: String? = null
    m.sendChat("  hello  ", taf) { back = it }
    settle()
    assertTrue("nothing sent", transport.requestsTo(messages).isEmpty())
    assertEquals(null, back)
    val w = m.waiting.value.single()
    assertEquals("hello", w.text)
    assertEquals(m.state.value.chatKey(taf), w.key)
  }

  @Test fun backOnlineWhatWaitsGoesOnceEachInTheOrderItWasWritten() = runTest {
    reads()
    val m = model()
    m.networkChanged(false)
    m.sendChat("first", taf) {}
    m.sendChat("second", taf) {}
    settle()
    m.networkChanged(true)
    settle()
    assertEquals(listOf("first", "second"), sentTexts())
    assertTrue("nothing left waiting", m.waiting.value.isEmpty())
    // The network saying it's back twice sends nothing twice.
    m.networkChanged(true)
    settle()
    assertEquals(2, transport.requestsTo(messages).size)
  }

  @Test fun dontSendPutsItsWordsBackInTheBoxAndNothingGoesLater() = runTest {
    reads()
    val m = model()
    m.networkChanged(false)
    m.sendChat("not this one", taf) {}
    settle()
    val key = m.state.value.chatKey(taf)
    m.setDraft(taf, "what I'm writing now")
    m.dontSend(m.waiting.value.single())
    assertTrue(m.waiting.value.isEmpty())
    assertEquals("not this one\nwhat I'm writing now", m.state.value.drafts[key])
    m.networkChanged(true)
    settle()
    assertTrue("never sent", transport.requestsTo(messages).isEmpty())
  }

  @Test fun whatWaitsGoesWithTheAccountThatWroteItAndIsNeverSentForAnother() = runTest {
    reads()
    val m = model()
    m.networkChanged(false)
    m.sendChat("mine", taf) {}
    settle()
    m.signOut(tellKiff = false)
    assertTrue(m.waiting.value.isEmpty())
    m.networkChanged(true)
    settle()
    assertTrue(transport.requestsTo(messages).isEmpty())
  }

  @Test fun aMessageTooLongComesBackAndDoesntWait() = runTest {
    reads()
    val m = model()
    m.networkChanged(false)
    var back: String? = null
    val long = "x".repeat(bot.tafs.app.model.Chat.LIMIT + 1)
    m.sendChat(long, taf) { back = it }
    assertEquals(long, back)
    assertTrue(m.waiting.value.isEmpty())
    assertFalse(m.state.value.chatErrors[taf].isNullOrEmpty())
  }

  private fun body(key: String, i: Int) = bot.tafs.app.kiff.KiffClient.json.parseToJsonElement(String(transport.requestsTo(key)[i].body!!)).jsonObject

  /**
   * Written in one Coach conversation, and another is open when the internet is back: it goes to its own, as Windows does, and
   * nothing of it shows in the one open (fails when it goes back to its box, or into the conversation on screen).
   */
  @Test fun aMessageWaitingInACoachConversationThatIsntOpenGoesToItsOwn() = runTest {
    val coachSend = "POST /v1/tafs/setup_1/messages"
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["members.manage","cards.manage"]}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
    transport.answer("GET /v1/setup", 200, """{"setup":{"id":"setup_1","name":"Coach","kiff_agent":"setup-acme"}}""")
    transport.answer("GET /v1/tafs/setup_1/conversation", 200, """{"messages":[]}""")
    transport.answer("GET /v1/tafs/setup_1/conversation/s1", 200, """{"messages":[]}""")
    transport.answer("GET /v1/tafs/setup_1/conversation/s2", 200, """{"messages":[]}""")
    transport.answer(coachSend, 200, """{"session":"s1","new_session":false}""")
    val m = model()
    m.loadCoach()
    settle()
    m.openCoachChat("s1")
    m.networkChanged(false)
    m.sendChat("Only orders under 50", COACH_CHAT) {}
    settle()
    val written = m.waiting.value.single().key
    m.openCoachChat("s2")
    m.networkChanged(true)
    settle()
    assertEquals(1, transport.requestsTo(coachSend).size)
    assertEquals("Only orders under 50", body(coachSend, 0).getValue("text").jsonPrimitive.content)
    assertEquals("s1", body(coachSend, 0).getValue("session").jsonPrimitive.content)
    assertTrue("nothing left waiting", m.waiting.value.isEmpty())
    assertTrue("not back in its box", m.state.value.drafts[written].isNullOrEmpty())
    assertTrue("nothing in the conversation open", m.state.value.chats[COACH_CHAT].orEmpty().none { it.text == "Only orders under 50" })
    assertTrue("no Not sent anywhere", m.state.value.chatUnsent.values.flatten().isEmpty())
  }

  /**
   * Back online, the send finds no internet again before it's answered: it isn't Not sent, it waits on under the same id, and
   * goes under it once the internet is back (fails when it's left as Not sent, or given back to the box).
   */
  @Test fun aSendTheInternetDroppedAgainWaitsOnUnderItsOwnId() = runTest {
    transport.drop(messages)
    reads()
    val m = model()
    m.networkChanged(false)
    m.sendChat("lost on the way", taf) {}
    settle()
    val id = m.waiting.value.single().messageId
    transport.hold(messages)
    m.networkChanged(true)
    settle()
    m.networkChanged(false)
    transport.release(messages)
    settle()
    val w = m.waiting.value.single()
    assertEquals(id, w.messageId)
    assertEquals("lost on the way", w.text)
    assertTrue("not Not sent", m.state.value.chatUnsent.values.flatten().isEmpty())
    assertTrue("not back in the box", m.state.value.drafts[w.key].isNullOrEmpty())
    m.networkChanged(true)
    settle()
    assertTrue(m.waiting.value.isEmpty())
    assertEquals(listOf("lost on the way", "lost on the way"), sentTexts())
    assertEquals(id, body(messages, 1).getValue("client_message_id").jsonPrimitive.content)
  }

  @Test fun onlineAMessageGoesAtOnceAndNeverWaits() = runTest {
    reads()
    val m = model()
    m.networkChanged(true)
    m.sendChat("now", taf) {}
    settle()
    assertEquals(listOf("now"), sentTexts())
    assertTrue(m.waiting.value.isEmpty())
  }
}
