package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.Words
import bot.tafs.app.push.Alert
import bot.tafs.app.push.AlertNotifier
import bot.tafs.app.push.AlertPayload
import java.security.KeyFactory
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.time.Instant
import java.util.Base64
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Going back from a version Coach installed itself (install line B): the alert's Go back button carries tafs cloud's single-use
 * token, opens the taf's versions, and the way back goes out only as the person's own signed act, `POST …/versions/{from}/go-back` with
 * the fingerprint over it, as `…/live` is signed. Nothing is sent from the notification, unsigned, or from a view-only session. A
 * fake tafs cloud stands in: no real version is installed.
 */
class CoachGoBackTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val t0 = Instant.parse("2026-12-04T19:00:00Z")
  private val goBack1 = "POST /v1/tafs/taf_1/versions/1/go-back"

  private fun alert(extra: Map<String, String> = emptyMap(), drop: Set<String> = emptySet()) = (mapOf(
    "kind" to "alert", "open" to "taf", "taf_id" to "taf_1", "level" to "quiet",
    "title" to "Refunds is on version 2", "body" to "Coach installed it: only its instructions changed, under the same Cards.",
    "event" to "installed_unattended", "from" to "1", "to" to "2",
    "go_back" to "gb_token_1", "go_back_until" to "2026-12-05T19:00:00Z", "go_back_label" to "Go back",
  ) + extra) - drop

  @Test fun aCoachInstalledAlertCarriesItsGoBack() {
    val shown = AlertPayload.parse(alert(), t0) as Alert.Show
    val back = shown.goBack!!
    assertEquals("taf_1", back.tafCloudId)
    assertEquals(1, back.from)
    assertEquals("gb_token_1", back.token)
    assertEquals(Instant.parse("2026-12-05T19:00:00Z"), back.until)
    assertEquals("Go back", back.label)
    assertEquals("the alert's words go with it, to show beside the button", shown.body, back.words)
    assertEquals("the alert itself still opens the taf", AlertPayload.taf("taf_1"), shown.open)
  }

  /** Anything missing, malformed or past, and the alert shows with no button: the app never makes up a way back. */
  @Test fun noGoBackWithoutEveryPartStillToCome() {
    for (drop in listOf("go_back", "go_back_until", "go_back_label", "from", "taf_id")) {
      assertNull(drop, (AlertPayload.parse(alert(drop = setOf(drop)), t0) as Alert.Show).goBack)
    }
    for ((key, value) in listOf("event" to "taf_updated", "from" to "1.5", "from" to "-1", "go_back_until" to "tomorrow", "go_back_until" to "2026-12-04T18:59:59Z", "go_back" to " ")) {
      assertNull("$key=$value", (AlertPayload.parse(alert(mapOf(key to value)), t0) as Alert.Show).goBack)
    }
  }

  /** The button opens the taf's versions, and the way back it carries is read back whole; any other tap carries none. */
  @Test fun theButtonsIntentCarriesTheWayBackWhole() {
    val open = AlertPayload.goBack("taf_1")
    assertTrue(AlertPayload.opensVersions(open))
    assertEquals("taf_1", AlertPayload.tafOf(open))
    val until = Instant.parse("2026-12-05T19:00:00Z")
    assertEquals(Alert.GoBack("taf_1", 1, "gb_token_1", until, "Go back", "words"), AlertNotifier.goBackOf(open, 1, "gb_token_1", until.toEpochMilli(), "Go back", "words"))
    assertNull("a plain tap on a taf's alert", AlertNotifier.goBackOf(AlertPayload.taf("taf_1"), 1, "gb_token_1", until.toEpochMilli(), "Go back", "words"))
    assertNull("no token", AlertNotifier.goBackOf(open, 1, null, until.toEpochMilli(), "Go back", "words"))
    assertNull("no version", AlertNotifier.goBackOf(open, -1, "gb_token_1", until.toEpochMilli(), "Go back", "words"))
  }

  private fun reads(me: String = """{"tenant_id":"t_01","tenant_slug":"acme","tenant_display_name":"Acme Pay"}""") {
    transport.answer("GET /v1/me", 200, me)
    transport.answer(
      "GET /v1/home", 200,
      """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""",
    )
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{"refunds-1":{"use":true,"oversee":true,"manage":true}}}""")
    transport.answer("GET /v1/tafs/taf_1/versions", 200, """{"versions":[{"n":1,"created":"2026-10-20T09:00:00Z","live":false},{"n":2,"created":"2026-12-04T18:00:00Z","live":true}],"switching":null}""")
  }

  private suspend fun model(): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    return testModel(auth = auth, transport = transport, secrets = secrets, signer = signer, clock = { t0 }, start = false).also { it.restore() }
  }

  private val back = Alert.GoBack("taf_1", 1, "gb_token_1", Instant.parse("2026-12-05T19:00:00Z"), "Go back", "Coach installed it.")

  private fun verifies(i: Int): Boolean {
    val request = transport.requestsTo(goBack1)[i]
    val parts = request.headers.getValue("KIFF-Device-Signature").split(",")
    val message = KiffClient.requestMessage("t_01", "POST", "/v1/tafs/taf_1/versions/1/go-back", request.body!!, parts[0].removePrefix("t="))
    val key = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(signer.approvalPublicKeyDER))
    return Signature.getInstance("SHA256withECDSA").run {
      initVerify(key)
      update(message)
      verify(Base64.getDecoder().decode(parts[1].removePrefix("v1=")))
    }
  }

  @Test fun goingBackIsSignedWithTheFingerprintAndSendsTheToken() = runTest {
    reads()
    transport.answer(goBack1, 200, """{"live":1,"went_back":true}""")
    val m = model()
    m.offerGoBack(back)
    assertEquals(back, m.goBack("refunds-1", t0))
    assertTrue(m.goBackFromCoach("refunds-1"))
    assertEquals("one fingerprint", 1, auth.asked.size)
    assertEquals(1, transport.requestsTo(goBack1).size)
    assertEquals("""{"token":"gb_token_1"}""", String(transport.requestsTo(goBack1)[0].body!!))
    assertTrue("signed over this request, as …/live is", verifies(0))
    assertNull("used: gone", m.goBack("refunds-1", t0))
    assertNull(m.state.value.versionErrors["refunds-1"])
  }

  @Test fun backedOutOfTheFingerprintSendsNothingAndKeepsTheWayBack() = runTest {
    reads()
    transport.answer(goBack1, 200, """{"live":1,"went_back":true}""")
    val m = model()
    m.offerGoBack(back)
    auth.confirms = false
    assertFalse(m.goBackFromCoach("refunds-1"))
    assertTrue("nothing sent", transport.requestsTo(goBack1).isEmpty())
    assertEquals("still there to tap again", back, m.goBack("refunds-1", t0))
  }

  /** Refused (409 `go_back_*`): nothing switched, the way back is dropped, and the version is said to be still in Versions. */
  @Test fun aRefusedWayBackIsDroppedAndSaysWhy() = runTest {
    reads()
    transport.answer(goBack1, 409, """{"error":"that Go back has expired","code":"go_back_expired"}""")
    val m = model()
    m.offerGoBack(back)
    assertFalse(m.goBackFromCoach("refunds-1"))
    assertNull(m.goBack("refunds-1", t0))
    assertNotNull(m.state.value.versionErrors["refunds-1"])
    assertEquals(1, transport.requestsTo(goBack1).size)
  }

  /** tafs cloud's own words on a refusal, when it sends them, are what's shown. */
  @Test fun aRefusalsWordsAreTafsClouds() = runTest {
    reads()
    transport.answer(goBack1, 409, """{"error":"used","code":"go_back_used","words":"Nothing went back. Install version 1 from Versions instead."}""")
    val m = model()
    m.offerGoBack(back)
    assertFalse(m.goBackFromCoach("refunds-1"))
    assertEquals("Nothing went back. Install version 1 from Versions instead.", m.state.value.versionErrors["refunds-1"])
  }

  /** A refusal that comes before the token is taken (the check's `no_tool`) spends nothing: its words show, the way back stays. */
  @Test fun aRefusalBeforeTheTokenKeepsTheWayBack() = runTest {
    reads()
    transport.answer(goBack1, 409, """{"error":"version 1 isn't installed","code":"no_tool","words":"Version 1 isn't installed: its check reads a tool the taf no longer has."}""")
    val m = model()
    m.offerGoBack(back)
    assertFalse(m.goBackFromCoach("refunds-1"))
    assertEquals(back, m.goBack("refunds-1", t0))
    assertEquals("Version 1 isn't installed: its check reads a tool the taf no longer has.", m.state.value.versionErrors["refunds-1"])
  }

  /** 409 with no code at all is tafs cloud saying that version is live already: done, with nothing to say. */
  @Test fun aVersionLiveAlreadyIsDone() = runTest {
    reads()
    transport.answer(goBack1, 409, """{"error":"that version is live already"}""")
    val m = model()
    m.offerGoBack(back)
    assertTrue(m.goBackFromCoach("refunds-1"))
    assertNull(m.goBack("refunds-1", t0))
    assertNull(m.state.value.versionErrors["refunds-1"])
  }

  /** Cards that couldn't be read (503): nothing spent, so the way back stays to try again. */
  @Test fun cardsUnreadKeepTheWayBack() = runTest {
    reads()
    transport.answer(goBack1, 503, """{"error":"the Cards couldn't be read","code":"cards_unread"}""")
    val m = model()
    m.offerGoBack(back)
    assertFalse(m.goBackFromCoach("refunds-1"))
    assertEquals(back, m.goBack("refunds-1", t0))
    assertNotNull(m.state.value.versionErrors["refunds-1"])
  }

  @Test fun aViewOnlySessionSendsNothing() = runTest {
    reads(me = """{"tenant_id":"t_01","tenant_slug":"acme","approval_mode":"view"}""")
    transport.answer(goBack1, 200, """{"live":1,"went_back":true}""")
    val m = model()
    m.offerGoBack(back)
    assertFalse(m.goBackFromCoach("refunds-1"))
    assertTrue(transport.requestsTo(goBack1).isEmpty())
    assertTrue(auth.asked.isEmpty())
    assertEquals(Words.Approval.viewOnly, m.state.value.versionErrors["refunds-1"])
  }

  /** An ended way back is neither offered nor sent. */
  @Test fun anEndedWayBackIsGone() = runTest {
    reads()
    val m = model()
    m.offerGoBack(back.copy(until = t0.minusSeconds(1)))
    assertNull(m.goBack("refunds-1", t0))
    assertFalse(m.goBackFromCoach("refunds-1"))
    assertTrue(transport.requestsTo(goBack1).isEmpty())
  }
}
