package bot.tafs.app

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppModel
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Home
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.RanOut
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.RAN_OUT
import bot.tafs.app.views.RanOutCard
import java.io.File
import java.time.Instant
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A question that ran out (docs/api.md › A question that ran out; design/a-question-that-ran-out-mockup, the owner's yes of 29
 * December): Home's `ran_out` read as tafs cloud's contract has it, drawn in its taf's chat with Do it now and Leave it, and each
 * press sent to its own route. A fake tafs cloud stands in.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h900dp-port")
class RanOutTest {
  @get:Rule val compose = createComposeRule()

  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val me = """{"tenant_id":"t_01","tenant_slug":"acme","tenant_display_name":"Acme Pay","email":"you@company.example"}"""
  private val homeBody =
    """{"tafs":[{"id":"taf-aaaa0000000000000000","name":"Rae","kiff_agent":"rae-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],
        "others":[],"removing":[]}"""

  private fun contract(): String = File("../../contracts/home-ran-out.json").readText()

  private fun served(): List<RanOut> {
    val answer = KiffClient.json.parseToJsonElement(contract()).let { (it as kotlinx.serialization.json.JsonObject)["answer"]!! }
    return KiffClient.json.decodeFromJsonElement(Home.serializer(), answer).ranOut.orEmpty()
  }

  @Test fun theContractIsReadWhole() {
    val list = served()
    assertEquals(listOf("exc_2", "exc_1"), list.map { it.id })
    val money = list[0]
    assertEquals("Refund a payment", money.title)
    assertEquals("€120.00", money.amount)
    assertEquals("Order 1042, the wrong size", money.about)
    assertTrue(money.money)
    assertEquals(Instant.parse("2026-10-28T08:00:00Z"), money.askedAt)
    assertEquals(Instant.parse("2026-10-29T08:00:00Z"), money.ranOutAt)
    assertFalse(list[1].money)
    assertEquals("/v1/tafs/taf-aaaa0000000000000000/holds/exc_2/again", money.path(now = true))
    assertEquals("/v1/tafs/taf-aaaa0000000000000000/holds/exc_2/leave", money.path(now = false))
  }

  /** One that isn't whole is left out, never the rest; and the same hold twice is one. */
  @Test fun oneThatIsntWholeIsLeftOutAlone() {
    val home = KiffClient.json.decodeFromString(Home.serializer(), """{"ran_out":[
      {"id":"a","taf":{"id":"t","name":"Rae"},"title":"Create an event","asked":"2026-10-29T01:00:00Z","ran_out":"2026-10-29T02:00:00Z","nothing":"done"},
      {"id":"b","taf":{"id":"t","name":"Rae"},"title":"No times"},
      {"id":"","taf":{"id":"t"},"title":"No id","asked":"2026-10-29T01:00:00Z","ran_out":"2026-10-29T02:00:00Z"},
      "not an object",
      {"id":"a","taf":{"id":"t","name":"Rae"},"title":"Create an event","asked":"2026-10-29T01:00:00Z","ran_out":"2026-10-29T02:00:00Z","nothing":"done"}]}""")
    assertEquals(listOf("a"), home.ranOut.orEmpty().map { it.id })
  }

  @Test fun itSaysWhatItWasThatNothingWasPaidAndBothTimes() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val r = served()[0]
    val pressed = mutableListOf<Boolean>()
    compose.setContent { TafsTheme { RanOutCard(r, error = null) { _, now -> pressed += now; true } } }
    compose.onNodeWithTag(RAN_OUT + r.id).assertExists()
    compose.onNodeWithText(Words.NeedsYou.RanOut.label, ignoreCase = true).assertExists()
    compose.onNodeWithText("Refund a payment · €120.00").assertExists()
    compose.onNodeWithText("Order 1042, the wrong size").assertExists()
    compose.onNodeWithText(Words.NeedsYou.RanOut.nothingPaid).assertExists()
    compose.onNodeWithText("Asked", substring = true).assertExists()
    compose.onNodeWithText("Ran out", substring = true).assertExists()
    compose.onNodeWithText(Words.NeedsYou.RanOut.doItNow).performClick()
    compose.waitForIdle()
    compose.onNodeWithText(Words.NeedsYou.RanOut.leaveIt).performClick()
    compose.waitForIdle()
    assertEquals(listOf(true, false), pressed)
  }

  @Test fun oneThatDidntMoveMoneySaysNothingWasDoneAndItsWhy() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val r = served()[1]
    compose.setContent { TafsTheme { RanOutCard(r, error = "It couldn't be started.") { _, _ -> false } } }
    compose.onNodeWithText("Create an event").assertExists()
    compose.onNodeWithText(Words.NeedsYou.RanOut.nothingDone).assertExists()
    compose.onNodeWithText("It couldn't be started.").assertExists()
  }

  private fun reads(ranOut: String) {
    transport.answer("GET /v1/me", 200, me)
    transport.answer("GET /v1/home", 200, homeBody.dropLast(1) + """,$ranOut}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{"rae-1":{"use":true,"oversee":true,"manage":true}}}""")
  }

  private suspend fun model(): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return testModel(transport = transport, secrets = secrets, signer = softwareSigner(), clock = { Instant.parse("2026-10-29T10:00:00Z") }, start = false)
      .also { it.restore() }
  }

  private val oneServed = """"ran_out":[{"id":"exc_2","taf":{"id":"taf-aaaa0000000000000000","name":"Rae"},"title":"Refund a payment",
    "amount":"€120.00","asked":"2026-10-28T08:00:00.000Z","ran_out":"2026-10-29T08:00:00.000Z","nothing":"paid"}]"""

  /** Home asks for them by name, keeps them apart, and Leave it sends its own route and takes it away. */
  @Test fun homeAsksForThemAndLeaveItTakesOneAway() = runTest {
    reads(oneServed)
    transport.answer("POST /v1/tafs/taf-aaaa0000000000000000/holds/exc_2/leave", 200, """{"left":true}""")
    val m = model()
    assertTrue("Home says it draws them", transport.requestsTo("GET /v1/home").last().url.contains("ran_out"))
    assertEquals(listOf("exc_2"), m.ranOut.value.map { it.id })
    assertTrue(m.pressRanOut(m.ranOut.value.single(), now = false))
    assertEquals("{}", String(transport.requestsTo("POST /v1/tafs/taf-aaaa0000000000000000/holds/exc_2/leave").single().body!!))
    assertTrue(m.ranOut.value.isEmpty())
  }

  /** Over already for the whole account: it goes; any other refusal is said on its card and it stays. */
  @Test fun overAlreadyGoesAndAnotherRefusalIsSaid() = runTest {
    reads(oneServed)
    transport.answer("POST /v1/tafs/taf-aaaa0000000000000000/holds/exc_2/again", 503, """{"error":"unavailable","words":"The taf couldn't be started just now."}""")
    val m = model()
    assertFalse(m.pressRanOut(m.ranOut.value.single(), now = true))
    assertEquals("The taf couldn't be started just now.", m.ranOutErrors.value["exc_2"])
    assertEquals(1, m.ranOut.value.size)
    transport.answer("POST /v1/tafs/taf-aaaa0000000000000000/holds/exc_2/again", 409, """{"error":"over","code":"ran_out_over","words":"That's over."}""")
    assertFalse(m.pressRanOut(m.ranOut.value.single(), now = true))
    assertTrue(m.ranOut.value.isEmpty())
  }

  /** KIFF unread: what was shown stays, never "nothing ran out". */
  @Test fun unreadKeepsWhatWasShown() = runTest {
    reads(oneServed)
    val m = model()
    assertEquals(1, m.ranOut.value.size)
    transport.answer("GET /v1/home", 200, homeBody.dropLast(1) + ""","ran_out":[],"ran_out_unread":true}""")
    m.refresh()
    assertEquals(1, m.ranOut.value.size)
  }

}
