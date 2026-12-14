package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.AlertWords
import bot.tafs.app.push.Alert
import bot.tafs.app.push.AlertPayload
import bot.tafs.app.push.PushPlatform
import java.time.Instant
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What a phone does with alerts: turning them on, keeping them registered, and showing what arrives. A fake KIFF, tafs cloud and Firebase stand in. */
class PushTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val t0 = Instant.parse("2026-10-28T09:00:00Z")

  private class FakePush(
    override var available: Boolean = true,
    var allow: Boolean = true,
    var token: String? = "fcm_token_1",
  ) : PushPlatform {
    var asked = 0
    var tokens = 0
    var cleared = 0
    override fun clearShown() { cleared++ }
    override suspend fun allowed(): Boolean { asked++; return allow }
    override suspend fun token(): String? { tokens++; return token }
  }

  private val push = FakePush()
  private val me = """{"tenant_id":"t_01","tenant_slug":"acme","tenant_display_name":"Acme Pay"}"""
  private val target = """{"id":"tgt_1","signing_secret":"whsec_abcdefghijklmnopqrstuvwxyz0123"}"""
  private val alertTarget = "POST /v1/me/alert-targets"
  private val register = "POST /v1/push"

  private fun reads() {
    transport.answer("GET /v1/me", 200, me)
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
  }

  private suspend fun model(keyed: Boolean = true, platform: PushPlatform = push): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    if (keyed) secrets.save("1", AppModel.KEYED)
    return testModel(auth = auth, transport = transport, secrets = secrets, signer = signer, clock = { t0 }, start = false, push = platform).also { it.restore() }
  }

  private fun body(key: String, index: Int = 0) = KiffClient.json.parseToJsonElement(String(transport.requestsTo(key)[index].body!!)).jsonObject

  @Test fun turningOffUnregistersOnlyThisPhoneAndRefreshCannotTurnItOnAgain() = runTest {
    reads(); secrets.save("1", AppModel.ALERTS_ON)
    transport.answer(register, 200, """{"answers":true,"alerts":true}""")
    transport.answer("DELETE /v1/push", 200, """{"removed":true}""")
    val m = model()
    val before = transport.requestsTo(register).size
    m.turnOffAlerts(); m.syncPush()
    assertFalse(m.state.value.alertsReady)
    assertEquals("0", secrets.load(AppModel.ALERTS_ON))
    assertEquals("fcm_token_1", body("DELETE /v1/push").getValue("device_token").jsonPrimitive.content)
    assertEquals(before, transport.requestsTo(register).size)
  }

  @Test fun aKindChoiceIsSentAndKeptForThisPhoneWithoutChangingTheOthers() = runTest {
    reads(); secrets.save("1", AppModel.ALERTS_ON)
    transport.answer(register, 200, """{"answers":true,"alerts":true}""")
    val before = """{"enabled":true,"sound":true,"kinds":[{"id":"answered","title":"A taf answered someone","enabled":true},{"id":"needs_you","title":"A taf needs you","enabled":true}],"answering":{"title":"0 tafs","tafs":[]}}"""
    transport.answer("GET /v1/push", 200, before)
    transport.answer("GET /v1/push", 200, before.replace("someone\",\"enabled\":true", "someone\",\"enabled\":false"))
    val m = model(); m.loadPhoneAlerts(); m.setAlertKind("answered", false)
    val kinds = body(register, transport.requestsTo(register).lastIndex).getValue("kinds").jsonObject
    assertEquals("false", kinds.getValue("answered").jsonPrimitive.content)
    assertEquals("true", kinds.getValue("needs_you").jsonPrimitive.content)
    assertFalse(m.state.value.phoneAlerts!!.kinds.first().enabled)
    assertEquals("fcm_token_1", transport.requestsTo("GET /v1/push").first().headers["Tafs-Device-Token"])
  }

  // MARK: What arrives

  private val now = Instant.parse("2026-10-28T09:00:00Z")

  @Test fun aHeldCallsAlertBecomesANotificationThatOpensNeedsYou() {
    val alert = AlertPayload.parse(
      mapOf("kind" to "alert", "title" to "A taf needs you", "body" to "Refund waits for your answer.", "open" to "needs-you", "hold_id" to "h1", "level" to "interrupt", "expires_at" to "2026-10-28T09:10:00Z"),
      now,
    ) as Alert.Show
    assertEquals("A taf needs you", alert.title)
    assertEquals("Refund waits for your answer.", alert.body)
    assertEquals(AlertPayload.NEEDS_YOU, alert.open)
    assertEquals("h1", alert.tag)
    assertTrue(alert.loud)
    assertEquals(Instant.parse("2026-10-28T09:10:00Z"), alert.expiresAt)
  }

  @Test fun aSilentChangePushNamesWhatToReadAndNeverShows() {
    assertEquals(Alert.Changed("knock", "taf_9"), AlertPayload.parse(mapOf("kind" to "background", "change" to "knock", "taf_id" to "taf_9"), now))
    assertEquals(Alert.Changed("halted", null), AlertPayload.parse(mapOf("kind" to "background", "change" to "halted"), now))
    // A change of a kind this build doesn't know, or none, is ignored.
    assertNull(AlertPayload.parse(mapOf("kind" to "background", "change" to "weather"), now))
    assertNull(AlertPayload.parse(mapOf("kind" to "background"), now))
  }

  @Test fun aRequestForTasksOpensUsageAndIsQuiet() {
    val alert = AlertPayload.parse(mapOf("kind" to "alert", "title" to "More tasks asked for", "body" to "Open Usage.", "open" to "usage", "request_id" to "r1", "level" to "quiet"), now) as Alert.Show
    assertEquals(AlertPayload.USAGE, alert.open)
    assertEquals("r1", alert.tag)
    assertFalse(alert.loud)
  }

  @Test fun aDoorsAlertOpensItsTafAndReplacesThatTafsLastOne() {
    val alert = AlertPayload.parse(mapOf("kind" to "alert", "title" to "Refunds", "body" to "A new email at the door.", "open" to "taf", "taf_id" to "taf_9", "level" to "quiet"), now) as Alert.Show
    assertEquals("taf_9", AlertPayload.tafOf(alert.open))
    assertEquals(AlertPayload.taf("taf_9"), alert.tag)
    assertFalse(alert.loud)
    // Without its taf, it goes to Needs you, as an alert with no destination does.
    val bare = AlertPayload.parse(mapOf("kind" to "alert", "open" to "taf"), now) as Alert.Show
    assertEquals(AlertPayload.NEEDS_YOU, bare.open)
    assertEquals(null, AlertPayload.tafOf(AlertPayload.USAGE))
  }

  @Test fun anAlertWithoutWordsOrADestinationSaysWhatItIs() {
    val alert = AlertPayload.parse(mapOf("kind" to "alert", "hold_id" to "h1"), now) as Alert.Show
    assertEquals("A taf needs you", alert.title)
    assertEquals("Open Needs you to answer.", alert.body)
    assertEquals(AlertPayload.NEEDS_YOU, alert.open)
    assertEquals("a destination the app doesn't know is Needs you", AlertPayload.NEEDS_YOU, (AlertPayload.parse(mapOf("kind" to "alert", "open" to "elsewhere", "hold_id" to "h"), now) as Alert.Show).open)
    assertEquals("alert", (AlertPayload.parse(mapOf("kind" to "alert"), now) as Alert.Show).tag)
    val usage = AlertPayload.parse(mapOf("kind" to "alert", "open" to "usage", "request_id" to "r"), now) as Alert.Show
    assertEquals("tafs", usage.title)
  }

  @Test fun aHoldIsTheTagWhenBothAreNamed() {
    assertEquals("h1", (AlertPayload.parse(mapOf("kind" to "alert", "hold_id" to "h1", "request_id" to "r1"), now) as Alert.Show).tag)
  }

  @Test fun aHeldCallThatHasExpiredIsNotShown() {
    assertNull(AlertPayload.parse(mapOf("kind" to "alert", "hold_id" to "h1", "expires_at" to "2026-10-28T08:59:59Z"), now))
    assertNull("expiring now is expired", AlertPayload.parse(mapOf("kind" to "alert", "hold_id" to "h1", "expires_at" to "2026-10-28T09:00:00Z"), now))
    assertNotNull("an expiry it can't read doesn't hide the alert", AlertPayload.parse(mapOf("kind" to "alert", "hold_id" to "h1", "expires_at" to "soon"), now))
  }

  @Test fun theAnswerToAHeldCallTakesItsNotificationAway() {
    assertEquals(Alert.Clear("h1"), AlertPayload.parse(mapOf("kind" to "answered", "hold_id" to "h1"), now))
    assertNull("an answer that names nothing clears nothing", AlertPayload.parse(mapOf("kind" to "answered"), now))
  }

  @Test fun aMessageOfAKindThePhoneDoesNotKnowIsIgnored() {
    assertNull(AlertPayload.parse(mapOf("kind" to "something-new", "hold_id" to "h1"), now))
    assertNull(AlertPayload.parse(emptyMap(), now))
  }

  // MARK: Registering the phone

  // MARK: Signing out and back in (#464 item 16)

  @Test fun signingBackInToTheAccountBringsThisPhonesAlertsBackWithNoConfirmation() = runTest {
    reads(); secrets.save("1", AppModel.ALERTS_ON)
    transport.answer(register, 200, """{"answers":true,"alerts":true}""")
    val m = model()
    m.signOut(tellKiff = false)
    val before = transport.requestsTo(register).size
    m.useSession("at_2", "t_01")
    assertEquals(before + 1, transport.requestsTo(register).size)
    assertTrue(m.state.value.alertsReady)
    assertFalse(m.state.value.alertsOffSinceSignOut)
    assertEquals("1", secrets.load(AppModel.ALERTS_ON))
    assertTrue("nothing was signed", transport.requestsTo(alertTarget).isEmpty())
  }

  @Test fun alertsThatCannotComeBackOnSaySoOnce() = runTest {
    reads(); secrets.save("1", AppModel.ALERTS_ON)
    transport.answer(register, 200, """{"answers":true,"alerts":false}""")
    val m = model()
    m.signOut(tellKiff = false)
    m.useSession("at_2", "t_01")
    assertFalse(m.state.value.alertsReady)
    assertTrue(m.state.value.alertsOffSinceSignOut)
    assertNull("left off until the owner turns them on", secrets.load(AppModel.ALERTS_ON))
    m.dismissAlertsOff()
    assertFalse(m.state.value.alertsOffSinceSignOut)
  }

  @Test fun anotherAccountDoesNotGetThisAccountsAlerts() = runTest {
    reads(); secrets.save("1", AppModel.ALERTS_ON)
    transport.answer(register, 200, """{"answers":true,"alerts":true}""")
    val m = model()
    m.signOut(tellKiff = false)
    val before = transport.requestsTo(register).size
    m.useSession("at_2", "t_02")
    assertEquals(before, transport.requestsTo(register).size)
    assertFalse(m.state.value.alertsOffSinceSignOut)
    assertNull(secrets.load(AppModel.ALERTS_ON))
  }

  @Test fun aSignInOvertakenByAnotherGivesItNothingOfItsAlerts() = runTest {
    reads(); secrets.save("1", AppModel.ALERTS_ON)
    transport.answer(register, 200, """{"answers":true,"alerts":true}""")
    val m = model()
    m.signOut(tellKiff = false)
    val before = transport.requestsTo(register).size
    // Signing in to the account whose alerts were on, still reading, when another account's sign-in overtakes it.
    val slow = transport.holdNext("GET /v1/home")
    val first = launch { m.useSession("at_a", "t_01") }
    testScheduler.runCurrent()
    m.useSession("at_b", "t_02")
    slow.complete(Unit)
    first.join()
    assertEquals("the other account's phone isn't registered", before, transport.requestsTo(register).size)
    assertNull(secrets.load(AppModel.ALERTS_ON))
    assertFalse(m.state.value.alertsOffSinceSignOut)
  }

  @Test fun aPhoneIsRegisteredWithItsFirebaseTokenAndWhatSoundItWants() = runTest {
    reads()
    transport.answer(register, 200, """{"answers":true,"alerts":true}""")
    val cloud = bot.tafs.app.kiff.TafsCloud(transport, token = "at_1")
    val status = cloud.registerPush("fcm_token_1", sound = false, target = bot.tafs.app.kiff.AlertTarget("tgt_1", "whsec_x"))
    assertTrue(status.alerts)
    val sent = body(register)
    assertEquals("fcm_token_1", sent.getValue("device_token").jsonPrimitive.content)
    assertEquals("android", sent.getValue("platform").jsonPrimitive.content)
    assertEquals("production", sent.getValue("environment").jsonPrimitive.content)
    assertEquals("false", sent.getValue("sound").jsonPrimitive.content)
    assertEquals("tgt_1", sent.getValue("alert_target").jsonObject.getValue("id").jsonPrimitive.content)
    assertEquals("whsec_x", sent.getValue("alert_target").jsonObject.getValue("signing_secret").jsonPrimitive.content)
    assertEquals("https://cloud.tafs.kiff.dev/v1/kiff/alerts", cloud.alertsUrl)
  }

  @Test fun aPhoneWithNoTargetToHandOverSendsNone() = runTest {
    transport.answer(register, 200, """{"answers":true,"alerts":true}""")
    bot.tafs.app.kiff.TafsCloud(transport, token = "at_1").registerPush("fcm_token_1")
    assertNull(body(register)["alert_target"])
    assertEquals("true", body(register).getValue("sound").jsonPrimitive.content)
  }

  // MARK: Turning alerts on

  @Test fun turningOnAlertsReadsHomesStepsAgainSoTurnOnAlertsTicksAtOnce() = runTest {
    reads()
    transport.answer(alertTarget, 200, target)
    transport.answer(register, 200, """{"answers":true,"alerts":true}""")
    // tafs cloud's own answer once alerts are on for this person's phone (contracts/tafs-ready-some.json: alerts done).
    val answer = KiffClient.json.parseToJsonElement(java.io.File("../../contracts/tafs-ready-some.json").readText()).jsonObject.getValue("answer")
    transport.answer("GET /v1/ready", 200, answer.toString())
    val m = model()
    val before = transport.requestsTo("GET /v1/ready").size
    assertTrue(m.turnOnAlertsFromReady())
    assertEquals(before + 1, transport.requestsTo("GET /v1/ready").size)
    assertEquals(true, m.planAndReady.value.readySteps?.required?.first { it.id == "alerts" }?.done)
    // The tap needed no screen, so the phone says so: the line from Settings' return, in every language.
    assertEquals(bot.tafs.app.model.Words.Alert.nowOn, m.state.value.alertsRecheckLine)
    assertFalse(m.state.value.turningOnAlerts)
  }

  @Test fun alertsThatDontTurnOnReadNoStepsAndSayNothing() = runTest {
    reads()
    push.allow = false
    transport.answer("GET /v1/ready", 200, """{"steps":[]}""")
    val m = model()
    val before = transport.requestsTo("GET /v1/ready").size
    assertFalse(m.turnOnAlertsFromReady())
    assertEquals(before, transport.requestsTo("GET /v1/ready").size)
    assertEquals(null, m.state.value.alertsRecheckLine)
  }

  @Test fun turningOnAlertsAsksPermissionThenPointsKiffAtTafsCloudThenRegistersThePhone() = runTest {
    reads()
    transport.answer(alertTarget, 200, target)
    transport.answer(register, 200, """{"answers":true,"alerts":true}""")
    val m = model()
    assertTrue(m.turnOnAlerts())
    assertEquals(1, push.asked)
    // No fingerprint: the one it asked for signed a message nothing checked. The target's registration is signed with the
    // device key, with no prompt.
    assertTrue(auth.asked.isEmpty())
    val kiffRequest = transport.requestsTo(alertTarget).single()
    assertEquals("https://cloud.tafs.kiff.dev/v1/kiff/alerts", body(alertTarget).getValue("url").jsonPrimitive.content)
    assertTrue("a signed setup call", kiffRequest.headers.containsKey("KIFF-Device-Signature"))
    val sent = body(register)
    assertEquals("fcm_token_1", sent.getValue("device_token").jsonPrimitive.content)
    assertEquals("tgt_1", sent.getValue("alert_target").jsonObject.getValue("id").jsonPrimitive.content)
    assertTrue(m.state.value.alertsReady)
    assertEquals(true, m.state.value.canAnswerHolds)
    assertFalse(m.state.value.turningOnAlerts)
    assertEquals("1", secrets.load(AppModel.ALERTS_ON))
    assertNull("the secret is handed over, no longer kept", secrets.load(AppModel.HANDOFF))
    val order = transport.requests.map { it.method + " " + java.net.URI(it.url).path }
    assertTrue(order.indexOf("POST /v1/me/alert-targets") < order.indexOf("POST /v1/push"))
  }

  @Test fun aPhoneThatMayNotAnswerHeldCallsIsToldAndAlertsStayOff() = runTest {
    reads()
    transport.answer(alertTarget, 200, target)
    transport.answer(register, 200, """{"answers":false,"alerts":false}""")
    val m = model()
    assertFalse(m.turnOnAlerts())
    assertEquals(false, m.state.value.canAnswerHolds)
    assertFalse(m.state.value.alertsReady)
    assertEquals("Alerts go to the people who may answer held calls. Your role on this account can't.", AlertWords.foot(true, false))
  }

  @Test fun withoutTheNotificationPermissionNothingIsSent() = runTest {
    reads()
    push.allow = false
    val m = model()
    assertFalse(m.turnOnAlerts())
    // The guided dialog, with the way to tafs's switch in Settings, not a bare "Not done".
    assertTrue(m.state.value.alertsBlocked)
    assertTrue(auth.asked.isEmpty())
    assertTrue(transport.requestsTo(alertTarget).isEmpty() && transport.requestsTo(register).isEmpty())
  }

  @Test fun aPhoneThatGivesNoTokenSaysSo() = runTest {
    reads()
    push.token = null
    val m = model()
    assertFalse(m.turnOnAlerts())
    assertEquals("This phone didn't give tafs a push token. Try again in a moment.", m.state.value.lastError)
    assertTrue(transport.requestsTo(alertTarget).isEmpty())
  }

  @Test fun aBuildWithoutFirebaseSaysAlertsAreNotSetUp() = runTest {
    reads()
    val m = model(platform = FakePush(available = false))
    assertFalse(m.state.value.alertsAvailable)
    assertFalse(m.turnOnAlerts())
    assertEquals("Alerts aren't set up in this build of tafs.", m.state.value.lastError)
    assertEquals("Not available", AlertWords.status(false, false))
    assertEquals(AlertWords.NOT_IN_BUILD, AlertWords.foot(false, null))
  }

  @Test fun aSessionThatCannotSignForThePhoneCannotTurnOnAlerts() = runTest {
    reads()
    val m = model(keyed = false)
    assertFalse(m.turnOnAlerts())
    assertEquals("Sign in with KIFF again to turn on alerts: this sign-in can't sign for the phone.", m.state.value.lastError)
    assertEquals(0, push.asked)
  }

  // No fingerprint is asked, so one the phone would refuse doesn't stop alerts: the registration is signed with the device key.
  @Test fun alertsTurnOnWithNoFingerprintAsked() = runTest {
    reads()
    auth.confirms = false
    transport.answer(alertTarget, 200, target)
    transport.answer(register, 200, """{"answers":true,"alerts":true}""")
    val m = model()
    assertTrue(m.turnOnAlerts())
    assertTrue(auth.asked.isEmpty())
    assertEquals(1, transport.requestsTo(alertTarget).size)
    assertFalse(m.state.value.turningOnAlerts)
  }

  @Test fun aRoleKiffRefusesIsToldInWords() = runTest {
    reads()
    transport.answer(alertTarget, 403, """{"error":"forbidden"}""")
    val m = model()
    assertFalse(m.turnOnAlerts())
    assertEquals("Your role on this KIFF account can't turn on alerts.", m.state.value.lastError)
    transport.answer(alertTarget, 403, """{"error":"phone_alert_url_forbidden"}""")
  }

  @Test fun aKiffThatDoesNotSendAlertsToTafsYetIsToldInWords() = runTest {
    reads()
    transport.answer(alertTarget, 403, """{"error":"phone_alert_url_forbidden"}""")
    val m = model()
    assertFalse(m.turnOnAlerts())
    assertEquals("KIFF doesn't send alerts to tafs yet on this account.", m.state.value.lastError)
  }

  @Test fun aSecretTafsCloudDidNotTakeIsHandedOverAgainWithoutANewTarget() = runTest {
    reads()
    transport.answer(alertTarget, 200, target)
    transport.answer(register, 502, """{"error":"later"}""")
    val m = model()
    assertFalse(m.turnOnAlerts())
    assertEquals("Alerts aren't on for this phone yet. It isn't working on our side right now. Try again later.", m.state.value.lastError)
    assertNotNull("kept: KIFF already signs with it", secrets.load(AppModel.HANDOFF))
    transport.answer(register, 200, """{"answers":true,"alerts":true}""")
    m.dismissError()
    assertTrue(m.turnOnAlerts())
    assertEquals("one target only: no second registration", 1, transport.requestsTo(alertTarget).size)
    assertEquals("tgt_1", body(register, 1).getValue("alert_target").jsonObject.getValue("id").jsonPrimitive.content)
    assertNull(secrets.load(AppModel.HANDOFF))
  }

  @Test fun explicitOffKeepsAPendingSecretWithoutRegisteringThisPhone() = runTest {
    reads(); transport.answer(alertTarget, 200, target)
    transport.answer(register, 502, """{"error":"later"}""")
    transport.answer("DELETE /v1/push", 200, """{"removed":true}""")
    transport.answer("POST /v1/alerts", 200, """{"alerts":true}""")
    val m = model(); assertFalse(m.turnOnAlerts()); m.turnOffAlerts()
    val before = transport.requestsTo(register).size
    m.syncPush()
    assertEquals(before, transport.requestsTo(register).size)
    assertEquals("tgt_1", body("POST /v1/alerts").getValue("alert_target").jsonObject.getValue("id").jsonPrimitive.content)
    assertNull(secrets.load(AppModel.HANDOFF))
  }

  @Test fun aHandOffTafsCloudDidNotTakeIsHandedOverAtLaunchWithNoNewConfirmation() = runTest {
    reads()
    transport.answer(alertTarget, 200, target)
    transport.answer(register, 400, """{"error":"send the phone's push token, in hex"}""")
    val m = model()
    assertFalse(m.turnOnAlerts())
    val asked = auth.asked.size
    // tafs cloud takes it now: the next launch hands the same target over, with no fingerprint and no second target.
    transport.answer(register, 200, """{"answers":true,"alerts":true}""")
    m.syncPush()
    assertEquals(asked, auth.asked.size)
    assertEquals(1, transport.requestsTo(alertTarget).size)
    assertEquals("tgt_1", body(register, 1).getValue("alert_target").jsonObject.getValue("id").jsonPrimitive.content)
    assertNull(secrets.load(AppModel.HANDOFF))
    assertEquals("1", secrets.load(AppModel.ALERTS_ON))
  }

  // MARK: Staying registered

  @Test fun aPhoneThatNeverTurnedAlertsOnIsNeverRegistered() = runTest {
    reads()
    val m = model()
    m.tokenArrived("fcm_token_2")
    m.syncPush()
    assertTrue(transport.requestsTo(register).isEmpty())
    assertFalse(m.state.value.alertsReady)
  }

  @Test fun aPhoneThatTurnedAlertsOnIsRegisteredAgainAtLaunchAndWhenItsTokenChanges() = runTest {
    reads()
    transport.answer(register, 200, """{"answers":true,"alerts":true}""")
    secrets.save("1", AppModel.ALERTS_ON)
    val m = model()
    assertEquals("registered at launch", 1, transport.requestsTo(register).size)
    assertEquals("fcm_token_1", body(register, 0).getValue("device_token").jsonPrimitive.content)
    assertNull("nothing to hand over", body(register, 0)["alert_target"])
    assertTrue(m.state.value.alertsReady)
    m.tokenArrived("fcm_token_2")
    // The token's own registration runs on the view model's scope: asked directly here.
    m.syncPush()
    assertTrue(transport.requestsTo(register).size >= 2)
  }

  @Test fun theSoundSettingIsKeptAndSentAsTheAlertsSound() = runTest {
    reads()
    transport.answer(register, 200, """{"answers":true,"alerts":true}""")
    secrets.save("1", AppModel.ALERTS_ON)
    secrets.save("0", AppModel.ALERT_SOUND)
    val m = model()
    assertFalse(m.state.value.alertSound)
    assertEquals("false", body(register, 0).getValue("sound").jsonPrimitive.content)
  }

  @Test fun signingOutStopsThePhonesAlertsAndForgetsWhatWasKept() = runTest {
    reads()
    transport.answer(register, 200, """{"answers":true,"alerts":true}""")
    transport.answer("DELETE /v1/push/fcm_token_1", 200, """{"removed":true}""")
    transport.answer("POST /v1/auth/device/logout", 200, "{}")
    secrets.save("1", AppModel.ALERTS_ON)
    secrets.save("pending", AppModel.HANDOFF)
    val m = model()
    m.signOut()
    assertEquals(1, transport.requestsTo("DELETE /v1/push/fcm_token_1").size)
    assertNull(secrets.load(AppModel.ALERTS_ON))
    assertNull(secrets.load(AppModel.HANDOFF))
    assertFalse(m.state.value.alertsReady)
    assertEquals("the alerts in the shade go too", 1, push.cleared)
  }

  @Test fun aSignOutKiffDidntConfirmKeepsThePhonesAlerts() = runTest {
    reads()
    transport.answer(register, 200, """{"answers":true,"alerts":true}""")
    transport.answer("DELETE /v1/push/fcm_token_1", 200, """{"removed":true}""")
    transport.answer("POST /v1/auth/device/logout", 503, """{"error":"unavailable"}""")
    secrets.save("1", AppModel.ALERTS_ON)
    val m = model()
    val before = transport.requestsTo(register).size
    assertFalse(m.signOutAtKiff())
    // Still signed in, so its alerts are registered again at once, after the logout KIFF didn't take.
    assertTrue(m.state.value.signedIn)
    val order = transport.requests.map { "${it.method} ${java.net.URI.create(it.url).path}" }
    val logout = order.lastIndexOf("POST /v1/auth/device/logout")
    assertTrue(order.lastIndexOf(register) > logout)
    assertEquals(before + 1, transport.requestsTo(register).size)
    assertEquals("1", secrets.load(AppModel.ALERTS_ON))
    assertTrue(m.state.value.alertsReady)
  }

  // MARK: Where a tapped alert goes

  @Test fun aTappedAlertAsksForItsScreenOnceAndTheScreenTakesIt() = runTest {
    reads()
    val m = model()
    m.requestOpen(null)
    assertNull(m.state.value.requestedOpen)
    m.requestOpen(AlertPayload.NEEDS_YOU)
    assertEquals("needs-you", m.state.value.requestedOpen)
    m.openRequestTaken()
    assertNull(m.state.value.requestedOpen)
  }

  @Test fun alertsReadOnOffOrNotAvailable() {
    assertEquals("On", AlertWords.status(true, true))
    assertEquals("Off", AlertWords.status(true, false))
    assertTrue(AlertWords.foot(true, null)!!.startsWith("When a taf needs you"))
  }

  @Test fun aDoorsKnockOpensItsTafOnActivityAndAnyOtherTafAlertAsBefore() {
    val now = java.time.Instant.parse("2026-11-11T20:00:00Z")
    val knock = AlertPayload.parse(mapOf("kind" to "alert", "title" to "Refunds", "body" to "A stranger knocked", "open" to "taf", "taf_id" to "taf_9", "knock" to "k_1"), now) as Alert.Show
    assertEquals("taf_9", AlertPayload.tafOf(knock.open))
    assertTrue(AlertPayload.opensActivity(knock.open))
    val other = AlertPayload.parse(mapOf("kind" to "alert", "title" to "Refunds", "body" to "Its run ended", "open" to "taf", "taf_id" to "taf_9"), now) as Alert.Show
    assertEquals("taf_9", AlertPayload.tafOf(other.open))
    assertFalse(AlertPayload.opensActivity(other.open))
  }
}
