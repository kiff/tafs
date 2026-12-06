package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.app.AppModel.Welcome
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import java.io.File
import java.time.Instant
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The first-run welcome, once per person (docs/onboarding.md): "You're connected." and Let's go show only when tafs cloud says
 * `show: true`, and Let's go tells tafs cloud, which keeps it for every device. The phone keeps nothing and decides nothing:
 * tafs cloud's own answers, from `contracts/welcome.json`, drive each case.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class WelcomeOnceTest {
  private val t0 = Instant.parse("2026-12-06T21:00:00Z")
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val route = "GET /v1/me/welcome"
  private val seen = "POST /v1/me/welcome"

  /** tafs cloud's answer for [name] in `contracts/welcome.json`, as it wrote it. */
  private fun case(name: String): String {
    val cases = KiffClient.json.parseToJsonElement(File("../../contracts/welcome.json").readText()).jsonObject.getValue("cases").jsonArray
    val c = cases.map { it.jsonObject }.single { it.getValue("name").jsonPrimitive.content == name }
    return (c.getValue("body") as JsonObject).toString()
  }

  private suspend fun TestScope.model(): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["cards.manage"]}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return testModel(transport = transport, secrets = secrets, clock = { t0.plusMillis(currentTime) }, start = false, scope = backgroundScope)
      .also { it.restore() }
  }

  @Test fun aPersonWhoHasntSeenItIsShownItAndLetsGoIsKeptByTafsCloud() = runTest {
    transport.answer(route, 200, case("a person who hasn't seen it"))
    transport.answer(seen, 200, case("they tap Let's go"))
    val m = model()
    assertEquals(Welcome.Unread, m.welcome.value)
    m.loadWelcome()
    assertEquals(Welcome.Show, m.welcome.value)
    m.welcomeSeen()
    // The sheet goes at once, before tafs cloud answers.
    assertEquals(Welcome.Skip, m.welcome.value)
    runCurrent()
    assertEquals(1, transport.requestsTo(seen).size)
  }

  @Test fun aLaterSignInOnAnyDeviceShowsNothingAndSendsNothing() = runTest {
    transport.answer(route, 200, case("a later sign-in, on any device"))
    val m = model()
    m.loadWelcome()
    assertEquals(Welcome.Skip, m.welcome.value)
    // Let's go isn't drawn, so nothing is recorded.
    m.welcomeSeen()
    runCurrent()
    assertTrue(transport.requestsTo(seen).isEmpty())
  }

  /** An older tafs cloud (no route: 404, or no `welcome`), an error, or a dropped connection: no sheet, never a guess. */
  @Test fun noAnswerShowsNothing() = runTest {
    for (answer in listOf<() -> Unit>(
      { transport.answer(route, 404, """{"error":"not_found"}""") },
      { transport.answer(route, 200, """{}""") },
      { transport.answer(route, 200, """{"welcome":{}}""") },
      { transport.answer(route, 503, """{"error":"try again"}""") },
      { transport.drop(route) },
    )) {
      transport.reset()
      answer()
      val m = model()
      m.loadWelcome()
      assertEquals(Welcome.Skip, m.welcome.value)
    }
  }

  @Test fun anAnswerThatDoesntComeWithinTheWaitShowsNothing() = runTest {
    transport.answer(route, 200, case("a person who hasn't seen it"))
    transport.hold(route)
    val m = model()
    backgroundScope.launch { m.loadWelcome() }
    advanceTimeBy(AppModel.WELCOME_WAIT_MS - 1)
    assertEquals(Welcome.Unread, m.welcome.value)
    advanceTimeBy(2)
    assertEquals(Welcome.Skip, m.welcome.value)
  }

  /** Not kept by tafs cloud (a 503): the sheet still goes; it shows once more at the next sign-in, as tafs cloud says then. */
  @Test fun aLetsGoTafsCloudCouldntKeepStillClosesTheSheet() = runTest {
    transport.answer(route, 200, case("a person who hasn't seen it"))
    transport.answer(seen, 503, """{"error":"the welcome couldn't be kept just now: try again"}""")
    val m = model()
    m.loadWelcome()
    m.welcomeSeen()
    runCurrent()
    assertEquals(Welcome.Skip, m.welcome.value)
    assertEquals(1, transport.requestsTo(seen).size)
  }

  /** Signing out forgets this session's answer: the next sign-in, maybe someone else's, asks tafs cloud again. */
  @Test fun signingOutAsksAgainAtTheNextSignIn() = runTest {
    transport.answer(route, 200, case("a later sign-in, on any device"))
    val m = model()
    m.loadWelcome()
    assertEquals(Welcome.Skip, m.welcome.value)
    m.signOut(tellKiff = false)
    assertEquals(Welcome.Unread, m.welcome.value)
    // Signed out, nothing is asked.
    m.loadWelcome()
    assertEquals(Welcome.Unread, m.welcome.value)
    assertEquals(1, transport.requestsTo(route).size)
  }
}
