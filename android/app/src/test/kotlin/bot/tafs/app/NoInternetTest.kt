package bot.tafs.app

import bot.tafs.app.app.AppModel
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
