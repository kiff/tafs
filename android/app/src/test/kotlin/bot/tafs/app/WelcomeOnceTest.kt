package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.app.AppModel.Welcome
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import java.io.File
import java.time.Instant
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.cancel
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

  /**
   * Let's go sends what the shared flow says every app sends (contracts/flows/welcome.json, `lets_go`): its method, path and body,
   * whatever tafs cloud answers. Fails when the POST goes without its `{}` (plant: no body).
   */
  @Test fun letsGoSendsWhatTheSharedFlowSays() = runTest {
    val flow = KiffClient.json.parseToJsonElement(File("../../contracts/flows/welcome.json").readText()).jsonObject
    val cases = flow.getValue("lets_go").jsonArray.map { it.jsonObject }
    assertTrue("the flow has Let's go cases", cases.isNotEmpty())
    for (c in cases) {
      val sends = c.getValue("expect").jsonObject.getValue("sends").jsonObject
      val key = "${sends.getValue("method").jsonPrimitive.content} ${sends.getValue("path").jsonPrimitive.content}"
      assertEquals(seen, key)
      transport.reset()
      transport.answer(route, 200, case("a person who hasn't seen it"))
      // tafs cloud answers as the case gives: kept (200), not kept (503), or not reached.
      when (val answer = c.getValue("given").jsonObject.getValue("answer")) {
        is JsonObject -> transport.answer(seen, answer.getValue("status").jsonPrimitive.content.toInt(), answer.getValue("body").toString())
        else -> transport.drop(seen)
      }
      val m = model()
      m.loadWelcome()
      m.welcomeSeen()
      assertEquals(Welcome.Skip, m.welcome.value)
      runCurrent()
      val sent = transport.requestsTo(seen).single()
      val body = sent.body?.let { KiffClient.json.parseToJsonElement(String(it)) }
      assertEquals(c.getValue("id").jsonPrimitive.content, sends.getValue("body"), body)
      assertEquals("application/json", sent.headers["Content-Type"])
    }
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

  /**
   * The 177 late welcome (177 on a real phone: "You're connected." about 20 s after signing in): on a slow network whose read blocks
   * its thread, as a real one does, the decision still lands within 2 s of the session, not when the read returns. Real time,
   * real threads: virtual time can't show a read that can't be cancelled.
   */
  @Test fun onASlowNetworkTheDecisionLandsWithinTwoSecondsOfTheSession() {
    val slow = FakeTransport()
    slow.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["cards.manage"]}""")
    slow.answer(route, 200, case("a person who hasn't seen it"))
    slow.blockFor(route, 3_000)
    val keep = InMemorySecretStore().apply { save("at_1", AppModel.TOKEN); save("t_01", AppModel.TENANT); save("1", AppModel.KEYED) }
    val real = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob() + kotlinx.coroutines.Dispatchers.Default)
    try {
      kotlinx.coroutines.runBlocking {
        val m = testModel(transport = slow, secrets = keep, start = false, scope = real).also { it.restore() }
        val began = System.nanoTime()
        m.loadWelcome()
        val tookMs = (System.nanoTime() - began) / 1_000_000
        assertTrue("decided in $tookMs ms", tookMs < 2_000)
        assertEquals(Welcome.Skip, m.welcome.value)
      }
    } finally {
      real.cancel()
    }
  }

  /** The session taken by a sign-in starts the read itself, before the account's other reads, so the sheet finds it under way. */
  @Test fun aSignInStartsTheReadAsTheSessionIsTaken() = runTest {
    transport.answer(route, 200, case("a person who hasn't seen it"))
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["cards.manage"]}""")
    val m = testModel(transport = transport, secrets = secrets, clock = { t0.plusMillis(currentTime) }, start = false, scope = backgroundScope)
    m.useSession("at_1", "t_01")
    runCurrent()
    assertEquals(1, transport.requestsTo(route).size)
    assertEquals(Welcome.Show, m.welcome.value)
    // The sheet's own ask shares it: no second read.
    m.loadWelcome()
    assertEquals(1, transport.requestsTo(route).size)
  }

  /**
   * 177's late welcome itself: the account's load (`GET /v1/me` first) takes 20 s, and the welcome is decided within 2 s of the
   * session anyway, because its read starts before that load, not after it.
   */
  @Test fun aSlowAccountLoadDoesntHoldTheWelcome() = runTest {
    transport.answer(route, 200, case("a person who hasn't seen it"))
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["cards.manage"]}""")
    transport.hold("GET /v1/me")
    val m = testModel(transport = transport, secrets = secrets, clock = { t0.plusMillis(currentTime) }, start = false, scope = backgroundScope)
    backgroundScope.launch { m.useSession("at_1", "t_01") }
    advanceTimeBy(2_000)
    assertEquals(Welcome.Show, m.welcome.value)
    transport.release("GET /v1/me")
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

  /**
   * A new sign-in straight over a session, with no sign-out between: tafs cloud is asked again, for whoever signed in now.
   * Fails when a sign-in keeps the last session's answer (plant: the sign-in's reset to Unread removed).
   */
  @Test fun aNewSignInOverASessionAsksAgain() = runTest {
    transport.answer(route, 200, case("a later sign-in, on any device"))
    transport.answer(route, 200, case("a person who hasn't seen it"))
    val m = model()
    m.loadWelcome()
    assertEquals(Welcome.Skip, m.welcome.value)
    m.useSession("at_2", "t_01")
    runCurrent()
    assertEquals(2, transport.requestsTo(route).size)
    assertEquals(Welcome.Show, m.welcome.value)
  }

  /**
   * The last account's answer, coming back after a new sign-in, never decides the new account's welcome: the sign-in cancels
   * that decision, and a decision for an earlier account changes nothing. Fails when both guards are gone (plant: the
   * sign-in's cancel and the account check removed); either one alone holds it.
   */
  @Test fun theLastAccountsLateAnswerDoesntDecideTheNextOnes() = runTest {
    // In the order the reads come back: the last account's (show), then the new one's (not again).
    transport.answer(route, 200, case("a person who hasn't seen it"))
    transport.answer(route, 200, case("a later sign-in, on any device"))
    val lastAccounts = transport.holdNext(route)
    val m = model()
    backgroundScope.launch { m.loadWelcome() }
    runCurrent()
    transport.hold(route)
    backgroundScope.launch { m.useSession("at_2", "t_01") }
    runCurrent()
    lastAccounts.complete(Unit)
    runCurrent()
    assertEquals(Welcome.Unread, m.welcome.value)
    transport.release(route)
    runCurrent()
    assertEquals(Welcome.Skip, m.welcome.value)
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
