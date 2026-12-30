package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.signing.FirstYesAuthenticator
import bot.tafs.app.signing.PromptClosed
import java.io.File
import java.time.Instant
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * "Your fingerprint is your yes" before the first fingerprint (contracts/flows/welcome.json, `first_yes` and its `yes` cases;
 * docs/onboarding.md): the page shows unless tafs cloud says, whole, that it was read; its button goes on and is kept by tafs
 * cloud; Not now goes back with nothing approved and nothing sent; "Why?" only shows it. A fake tafs cloud stands in.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class FirstYesTest {
  private val t0 = Instant.parse("2026-12-30T09:00:00Z")
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val route = "GET /v1/me/welcome"
  private val seen = "POST /v1/me/welcome"
  private val flow = KiffClient.json.parseToJsonElement(File("../../contracts/flows/welcome.json").readText()).jsonObject
  private val yesCases = flow.getValue("yes").jsonArray.map { it.jsonObject }

  private suspend fun TestScope.model(): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["cards.manage"]}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return testModel(transport = transport, secrets = secrets, clock = { t0.plusMillis(currentTime) }, start = false, scope = backgroundScope)
      .also { it.restore() }
  }

  /** Each of the flow's reads of the yes, as tafs cloud may answer: the page shows exactly where the case says. */
  @Test fun eachOfTheFlowsReadsOfTheYesShowsThePageWhereItSays() = runTest {
    val reads = yesCases.filter { (it.getValue("given") as JsonObject).containsKey("answer") }
    assertTrue("the flow has reads of the yes", reads.size >= 5)
    for (case in reads) {
      transport.reset()
      val answer = (case.getValue("given") as JsonObject).getValue("answer")
      if (answer is JsonPrimitive) transport.drop(route)
      else answer.jsonObject.let { transport.answer(route, it.getValue("status").jsonPrimitive.content.toInt(), it.getValue("body").toString()) }
      val m = model()
      m.loadWelcome()
      runCurrent()
      val asked = backgroundScope.async { m.askFirstYes() }
      runCurrent()
      val shows = (case.getValue("expect") as JsonObject).getValue("shows").jsonPrimitive.content.toBoolean()
      assertEquals(case.getValue("id").jsonPrimitive.content, shows, m.firstYes.value != null)
      if (shows) m.answerFirstYes(false)
      runCurrent()
      assertEquals(!shows, asked.await())
    }
  }

  /** Its button goes on to the fingerprint and sends what the flow says, once; the next fingerprint asks nothing. */
  @Test fun itsButtonGoesOnAndIsKeptByTafsCloud() = runTest {
    val case = yesCases.single { it.getValue("id").jsonPrimitive.content == "its-button-was-tapped" }
    val sends = (case.getValue("expect") as JsonObject).getValue("sends").jsonObject
    transport.answer(route, 200, """{"welcome":{"show":false},"yes":{"show":true}}""")
    transport.answer(seen, 200, """{"yes":{"show":false,"seen_at":"2026-12-30T09:00:00.000Z"}}""")
    val m = model()
    m.loadWelcome()
    val asked = backgroundScope.async { m.askFirstYes() }
    runCurrent()
    assertNotNull(m.firstYes.value)
    m.answerFirstYes(true)
    runCurrent()
    assertTrue(asked.await())
    assertNull(m.firstYes.value)
    val sent = transport.requestsTo(seen).single()
    assertEquals(sends.getValue("path").jsonPrimitive.content, java.net.URI.create(sent.url).path)
    assertEquals(sends.getValue("body"), KiffClient.json.parseToJsonElement(String(sent.body!!)))
    // Read here now: the next fingerprint goes straight on.
    assertTrue(m.askFirstYes())
    assertNull(m.firstYes.value)
  }

  /** Not now goes back: nothing approved, nothing sent; and the page shows again at the next fingerprint. */
  @Test fun notNowGoesBackWithNothingSent() = runTest {
    transport.answer(route, 200, """{"welcome":{"show":false},"yes":{"show":true}}""")
    val m = model()
    m.loadWelcome()
    val asked = backgroundScope.async { m.askFirstYes() }
    runCurrent()
    m.answerFirstYes(false)
    runCurrent()
    assertFalse(asked.await())
    assertTrue(transport.requestsTo(seen).isEmpty())
    val again = backgroundScope.async { m.askFirstYes() }
    runCurrent()
    assertNotNull("shown again", m.firstYes.value)
    m.answerFirstYes(false)
    runCurrent()
    assertFalse(again.await())
  }

  /** "Why?" shows the page to read: its button does nothing, and nothing is sent or kept. */
  @Test fun whyOnlyShowsIt() = runTest {
    transport.answer(route, 200, """{"welcome":{"show":false},"yes":{"show":true}}""")
    val m = model()
    m.whyFirstYes()
    assertTrue(m.firstYes.value!!.why)
    m.answerFirstYes(true)
    runCurrent()
    assertNull(m.firstYes.value)
    assertTrue(transport.requestsTo(seen).isEmpty())
    // Not read by it: the next fingerprint still shows the page.
    val asked = backgroundScope.async { m.askFirstYes() }
    runCurrent()
    assertNotNull(m.firstYes.value)
    m.answerFirstYes(false)
    runCurrent()
    assertFalse(asked.await())
  }

  /** With no page this app can say, the fingerprint is asked as before, and nothing is kept as read. */
  @Test fun noPageToSayGoesOnAndKeepsNothing() = runTest {
    transport.answer(route, 200, """{"welcome":{"show":false},"yes":{"show":true}}""")
    val m = model()
    val asked = backgroundScope.async { m.askFirstYes() }
    runCurrent()
    m.firstYesUnsaid()
    runCurrent()
    assertTrue(asked.await())
    assertTrue(transport.requestsTo(seen).isEmpty())
  }

  /** Every fingerprint passes the page first: left, it's a closed prompt and no fingerprint is asked; gone on, it's asked. */
  @Test fun theAuthenticatorAsksThePageBeforeEachFingerprint() = runTest {
    val inner = FakeAuthenticator()
    var answer = false
    val gate = FirstYesAuthenticator(inner) { { answer } }
    try {
      gate.authenticate("Approve")
      fail("left the page: a closed prompt")
    } catch (_: PromptClosed) {
    }
    assertTrue("no fingerprint asked", inner.asked.isEmpty())
    answer = true
    assertTrue(gate.authenticate("Approve"))
    assertEquals(listOf("Approve"), inner.asked)
    // No ask set: straight on.
    assertTrue(FirstYesAuthenticator(inner) { null }.authenticate("Approve"))
  }
}
