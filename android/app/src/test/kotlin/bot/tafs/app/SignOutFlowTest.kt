package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.app.Mode
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.push.PushPlatform
import java.io.File
import kotlinx.coroutines.async
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Every case of the shared sign-out flow (contracts/flows/sign-out.json), run through [AppModel.signOutAtKiff], as iPhone and
 * iPad's SignOutFlowTests and the Chrome extension's signout-flow test run it: this phone's alerts are taken back before KIFF
 * is asked; when they can't be, KIFF isn't asked and the person is offered Try again or Sign out anyway, which asks KIFF
 * whatever the alerts. Beside the flow's own expectations, the order: the take-back comes before KIFF, and a take-back that
 * fails is tried three times. Plants: KIFF asked whatever the alerts, Sign out anyway still stopping, KIFF asked before the
 * take-back, or no tries again, each fail here.
 */
class SignOutFlowTest {
  private class FakePush(override val available: Boolean = true) : PushPlatform {
    override fun clearShown() {}
    override suspend fun allowed(): Boolean = true
    override suspend fun token(): String? = "fcm_token_1"
  }

  private val logout = "POST /v1/auth/device/logout"
  private val takeBack = "DELETE /v1/push/fcm_token_1"
  private val register = "POST /v1/push"

  private val flow = KiffClient.json.parseToJsonElement(File("../../contracts/flows/sign-out.json").readText()).jsonObject

  @Test fun everyCaseOfTheSharedSignOutFlow() = runTest {
    val cases = flow.getValue("cases").jsonArray.map { it.jsonObject }
    assertTrue("the flow has cases", cases.size >= 9)
    for (case in cases) run(case)
  }

  /** A signed-in phone whose alerts are [alerts] (none, or registered with take-back answering [takeBackStatuses] in turn). */
  private suspend fun kotlinx.coroutines.test.TestScope.phone(transport: FakeTransport, alerts: Boolean, vararg takeBackStatuses: Int): AppModel {
    val secrets = InMemorySecretStore()
    val auth = FakeAuthenticator()
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","tenant_display_name":"Acme Pay"}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
    transport.answer(register, 200, """{"answers":true,"alerts":true}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    if (alerts) secrets.save("1", AppModel.ALERTS_ON)
    for (status in takeBackStatuses) transport.answer(takeBack, status, if (status < 300) """{"removed":true}""" else """{"error":"unavailable"}""")
    return testModel(auth = auth, transport = transport, secrets = secrets, signer = softwareSigner(auth), start = false, scope = backgroundScope, push = FakePush())
      .also { it.restore() }
  }

  /** The question goes with the session: signed out from elsewhere, it's never left on the next screen. */
  @Test fun theAlertsQuestionGoesWithTheSession() = runTest {
    val transport = FakeTransport()
    val m = phone(transport, alerts = true, 503)
    assertEquals(false, m.signOutAtKiff())
    assertNotNull(m.alertsStillOn.value)
    m.signOut(tellKiff = false)
    assertNull(m.alertsStillOn.value)
  }

  /** KIFF didn't answer, then the alerts can't be taken back on a later try: the trying stops, and the person is asked. */
  @Test fun aLaterTryThatCantTakeTheAlertsBackAsks() = runTest {
    val transport = FakeTransport()
    transport.answer(logout, 503, """{"error":"unavailable"}""")
    val m = phone(transport, alerts = true, 200, 503)
    assertEquals(false, m.signOutAtKiff())
    assertEquals(AppModel.NOT_SIGNED_OUT, m.state.value.signOutError)
    // The first try again after 2 s, then its take-back's own waits (1 s, 2 s): well before the next try (10 s).
    testScheduler.advanceTimeBy(6_000); testScheduler.runCurrent()
    assertNotNull("asked, not left trying", m.alertsStillOn.value)
    assertNull(m.state.value.signOutError)
    assertEquals("KIFF asked once, never while the alerts are on", 1, transport.requestsTo(logout).size)
  }

  /** Sign out anyway with KIFF not answering: alerts it never took back aren't registered again on each try. */
  @Test fun signOutAnywayNeverRegistersAlertsItDidntTakeBack() = runTest {
    val transport = FakeTransport()
    transport.answer(logout, 503, """{"error":"unavailable"}""")
    val m = phone(transport, alerts = true, 503)
    val registered = transport.requestsTo(register).size
    assertEquals(false, m.signOutAtKiff(anyway = true))
    assertEquals(registered, transport.requestsTo(register).size)
  }

  /** A second tap while a sign-out takes the alerts back does nothing: one take-back, one answer. */
  @Test fun oneSignOutAtATime() = runTest {
    val transport = FakeTransport()
    val m = phone(transport, alerts = true, 503)
    val first = async { m.signOutAtKiff() }
    testScheduler.runCurrent()
    assertEquals(false, m.signOutAtKiff())
    first.await()
    assertEquals("three tries, from the first tap only", 3, transport.requestsTo(takeBack).size)
  }

  private suspend fun kotlinx.coroutines.test.TestScope.run(case: JsonObject) {
    val id = case.getValue("id").jsonPrimitive.content
    val given = case.getValue("given").jsonObject
    val expect = case.getValue("expect").jsonObject
    val alerts = given.getValue("alerts").jsonPrimitive.content
    val anyway = given["anyway"]?.jsonPrimitive?.booleanOrNull == true

    val transport = FakeTransport()
    val secrets = InMemorySecretStore()
    val auth = FakeAuthenticator()
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","tenant_display_name":"Acme Pay"}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
    transport.answer(register, 200, """{"answers":true,"alerts":true}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    when (alerts) {
      "none" -> {}
      "taken_back" -> { secrets.save("1", AppModel.ALERTS_ON); transport.answer(takeBack, 200, """{"removed":true}""") }
      "not_taken_back" -> { secrets.save("1", AppModel.ALERTS_ON); transport.answer(takeBack, 503, """{"error":"unavailable"}""") }
      else -> error("$id: alerts '$alerts' isn't known to this runner")
    }
    when (val kiff = case["kiff"]?.jsonPrimitive) {
      null -> {}
      else -> if (kiff.content == "offline") transport.drop(logout) else transport.answer(logout, kiff.intOrNull!!, if (kiff.intOrNull!! < 300) "{}" else """{"error":"x"}""")
    }
    val m = testModel(auth = auth, transport = transport, secrets = secrets, signer = softwareSigner(auth), start = false, scope = backgroundScope, push = FakePush())
      .also { it.restore() }
    val registered = transport.requestsTo(register).size
    if (alerts != "none") assertTrue("$id: the phone's alerts are registered before", registered > 0)

    val out = m.signOutAtKiff(anyway = anyway)

    expect["signed_out"]?.jsonPrimitive?.booleanOrNull?.let { want ->
      assertEquals("$id: signed out", want, out)
      assertEquals("$id: the screen", want, m.state.value.mode == Mode.signedOut)
    }
    expect["kiff_asked"]?.jsonPrimitive?.booleanOrNull?.let { want ->
      assertEquals("$id: KIFF asked", want, transport.requestsTo(logout).isNotEmpty())
    }
    // The order the flow is about: this phone's alerts are taken back before KIFF ends the session.
    val order = transport.requests.map { "${it.method} ${java.net.URI.create(it.url).path}" }
    if (alerts == "taken_back" && order.contains(logout)) {
      assertTrue("$id: alerts taken back before KIFF", order.indexOf(takeBack) in 0 until order.indexOf(logout))
    }
    if (alerts == "not_taken_back" && !anyway) assertEquals("$id: the take-back is tried three times", 3, transport.requestsTo(takeBack).size)
    if (anyway) assertTrue("$id: Sign out anyway doesn't wait on the alerts", transport.requestsTo(takeBack).isEmpty())
    if (expect["says_why"]?.jsonPrimitive?.booleanOrNull == true) assertNotNull("$id: says why", m.state.value.signOutError)
    if (expect["alerts_registered_again"]?.jsonPrimitive?.booleanOrNull == true) {
      assertTrue("$id: the alerts come back", transport.requestsTo(register).size > registered)
    }
    val asks = expect["asks"]?.jsonArray?.map { it.jsonPrimitive.content }
    if (asks != null) {
      assertEquals("$id: the choices the flow names", listOf("try_again", "sign_out_anyway"), asks)
      assertNotNull("$id: asks Try again or Sign out anyway", m.alertsStillOn.value)
      assertNull("$id: no sign-out error beside the question", m.state.value.signOutError)
    } else {
      assertNull("$id: asks nothing", m.alertsStillOn.value)
    }
  }
}
