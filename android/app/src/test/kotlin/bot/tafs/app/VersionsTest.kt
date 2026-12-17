package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.AgentDraft
import bot.tafs.app.kiff.DraftCard
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.TrialSummary
import bot.tafs.app.kiff.Version
import bot.tafs.app.model.Money
import bot.tafs.app.model.VersionWords
import java.security.KeyFactory
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.time.Instant
import java.util.Base64
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A taf's versions: read, and installed, forward or back, behind one confirmation. A fake KIFF and tafs cloud stand
 * in: no real taf's version is installed and no real Card is confirmed.
 */
class VersionsTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val t0 = Instant.parse("2026-10-28T09:00:00Z")

  private val me = """{"tenant_id":"t_01","tenant_slug":"acme","tenant_display_name":"Acme Pay"}"""
  private val home =
    """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}"""

  private val versions = "GET /v1/tafs/taf_1/versions"
  private val switch2 = "POST /v1/tafs/taf_1/versions/2/switch"
  private val live2 = "POST /v1/tafs/taf_1/versions/2/live"
  private val cancel = "DELETE /v1/tafs/taf_1/switching"
  private val draftGet = "GET /v1/me/agent-drafts/dr_1"
  private val draftConfirm = "POST /v1/me/agent-drafts/dr_1/confirm"

  private fun v1(live: Boolean) = """{"n":1,"note":"First","created":"2026-10-20T09:00:00Z","live":$live}"""
  private fun v2(live: Boolean, draft: Boolean) =
    """{"n":2,"note":"Refund up to 100","by":"setup","created":"2026-10-27T09:00:00Z","live":$live${if (draft) ""","draft":"dr_1"""" else ""}}"""
  private fun state(vararg v: String, switching: String = "null") = """{"versions":[${v.joinToString(",")}],"switching":$switching}"""
  private fun switching(draft: String?) = """{"switching":{"n":2,"draft":${draft?.let { "\"$it\"" } ?: "null"},"at":"2026-10-28T09:00:00Z"}}"""

  private fun draft(status: String = "draft", version: String = "v3") =
    """{"id":"dr_1","agent_id":"refunds-1","status":"$status","version":"$version","label":"Refunds",
        "cards":[{"grants":[{"action":"create_refund","title":"Refund a payment","per_action_max":[{"quantity":"sum(amount)","max":10000,"unit":"EUR","scale":2}]}],
                  "aggregates":[{"quantity":"sum(amount)","limit":100000,"window":"day","unit":"EUR","scale":2}],
                  "revises":"c1","current":{"grants":[{"action":"create_refund","title":"Refund a payment","per_action_max":[{"quantity":"sum(amount)","max":5000,"unit":"EUR","scale":2}]}]}}]}"""

  private fun reads(manage: Boolean = true) {
    transport.answer("GET /v1/me", 200, me)
    transport.answer("GET /v1/home", 200, home)
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{"refunds-1":{"use":true,"oversee":true,"manage":$manage}}}""")
  }

  private suspend fun model(keyed: Boolean = true): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    if (keyed) secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    return testModel(auth = auth, transport = transport, secrets = secrets, signer = signer, clock = { t0 }, start = false).also { it.restore() }
  }

  private fun verifies(publicDER: ByteArray, message: ByteArray, signatureBase64: String): Boolean {
    val key = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(publicDER))
    return Signature.getInstance("SHA256withECDSA").run {
      initVerify(key)
      update(message)
      verify(Base64.getDecoder().decode(signatureBase64))
    }
  }

  private fun sent(key: String) = transport.requestsTo(key)

  // MARK: Who manages a taf

  @Test fun aTafIsManagedOnlyWhereKiffSaysSo() = runTest {
    reads(manage = true)
    assertTrue(model().state.value.manages("refunds-1"))
  }

  @Test fun aViewerManagesNothingAndNeitherDoesAnUnreadAnswer() = runTest {
    reads(manage = false)
    val viewer = model().state.value
    assertFalse(viewer.manages("refunds-1"))
    assertFalse(viewer.manages("nobody"))
    val unread = FakeTransport().also {
      it.answer("GET /v1/me", 200, me); it.answer("GET /v1/home", 200, home)
      it.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}"""); it.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    }
    secrets.save("at_1", AppModel.TOKEN); secrets.save("t_01", AppModel.TENANT); secrets.save("1", AppModel.KEYED)
    val m = testModel(auth = auth, transport = unread, secrets = secrets, signer = signer, clock = { t0 }, start = false).also { it.restore() }
    assertFalse("KIFF didn't say: nothing is shown", m.state.value.manages("refunds-1"))
  }

  // MARK: Reading

  @Test fun theVersionsAreReadFromTafsCloudAndASwitchUnderWayWithThem() = runTest {
    reads()
    transport.answer(versions, 200, state(v1(true), v2(false, true), switching = """{"n":2,"draft":"dr_1","at":"2026-10-28T08:00:00Z"}"""))
    val m = model()
    m.loadVersions("refunds-1")
    val s = m.state.value
    assertEquals(listOf(1, 2), s.versions["refunds-1"]!!.map { it.n })
    assertTrue(s.versions["refunds-1"]!![0].live)
    assertEquals("dr_1", s.versions["refunds-1"]!![1].draft)
    assertEquals(2, s.switches["refunds-1"]!!.n)
    assertEquals("Bearer at_1", sent(versions).single().headers["Authorization"])
    assertEquals("https://cloud.tafs.kiff.dev/v1/tafs/taf_1/versions", sent(versions).single().url)
  }

  @Test fun versionsThatCannotBeReadSayWhy() = runTest {
    reads()
    transport.answer(versions, 500, """{"error":"later"}""")
    val m = model()
    m.loadVersions("refunds-1")
    assertEquals("Its versions couldn't be loaded. It isn't working on our side right now. Try again later.", m.state.value.versionErrors["refunds-1"])
    assertNull(m.state.value.versions["refunds-1"])
  }

  @Test fun aSwitchThatEndedIsForgotten() = runTest {
    reads()
    transport.answer(versions, 200, state(v1(true), v2(false, true), switching = """{"n":2,"draft":"dr_1"}"""))
    transport.answer(versions, 200, state(v1(false), v2(true, false)))
    val m = model()
    m.loadVersions("refunds-1")
    m.loadVersions("refunds-1")
    assertTrue(m.state.value.switches.isEmpty())
    assertTrue(m.state.value.versions["refunds-1"]!![1].live)
  }

  // MARK: Installing a version with no Card to change

  @Test fun aVersionWithNoCardIsConfirmedOnceThenMadeLive() = runTest {
    reads()
    transport.answer(versions, 200, state(v1(true), v2(false, false)))
    transport.answer(versions, 200, state(v1(false), v2(true, false)))
    transport.answer(switch2, 200, switching(null))
    transport.answer(live2, 200, """{"live":2}""")
    val m = model()
    m.loadVersions("refunds-1")
    val version = m.state.value.versions["refunds-1"]!![1]
    assertTrue(m.prepareSwitch(version, "refunds-1")!!.draft == null)
    val homeReads = transport.requestsTo("GET /v1/home").size
    assertTrue(m.useVersion(version, "refunds-1"))
    // With no Card of its own, the account is still read again: a new schedule's next run shows on Home at once.
    assertTrue("the account is read again after the install", transport.requestsTo("GET /v1/home").size > homeReads)
    assertEquals(listOf("Use version 2 of Refunds"), auth.asked)
    // The install is the phone's signed act: the approval key over the `…/live` request and its exact body (docs/api.md).
    val request = sent(live2).single()
    val parts = request.headers.getValue("KIFF-Device-Signature").split(",")
    val message = KiffClient.requestMessage("t_01", "POST", "/v1/tafs/taf_1/versions/2/live", request.body!!, parts[0].removePrefix("t="))
    assertTrue("the approval key signs the install itself", verifies(signer.approvalPublicKeyDER, message, parts[1].removePrefix("v1=")))
    assertTrue("no Card to read or confirm", transport.requests.none { it.url.contains("/agent-drafts") })
    assertTrue(m.state.value.versions["refunds-1"]!![1].live)
    assertTrue(m.state.value.switchingVersion.isEmpty())
    assertNull(m.state.value.versionErrors["refunds-1"])
    val order = transport.requests.map { it.method + " " + java.net.URI(it.url).path }
    assertTrue(order.toString(), order.indexOf("POST /v1/tafs/taf_1/versions/2/switch") < order.indexOf("POST /v1/tafs/taf_1/versions/2/live"))
  }

  @Test fun theSwitchIsBegunWithNoRedraftAndNoStop() = runTest {
    reads()
    transport.answer(switch2, 200, switching(null))
    transport.answer(live2, 200, """{"live":2}""")
    transport.answer(versions, 200, state(v1(false), v2(true, false)))
    val m = model()
    m.useVersion(Version(2, "n", null, t0, false), "refunds-1")
    val body = KiffClient.json.parseToJsonElement(String(sent(switch2).first().body!!)).jsonObject
    assertEquals("false", body.getValue("redraft").jsonPrimitive.content)
    assertEquals("false", body.getValue("stop_blocking").jsonPrimitive.content)
  }

  @Test fun anInstallTheOwnerDidNotConfirmDropsTheSwitchSoTheTafRunsAgain() = runTest {
    reads()
    auth.confirms = false
    transport.answer(switch2, 200, switching(null))
    transport.answer(cancel, 200, """{"cancelled":true}""")
    transport.answer(versions, 200, state(v1(true), v2(false, false)))
    val m = model()
    assertFalse(m.useVersion(Version(2, "n", null, t0, false), "refunds-1"))
    assertEquals(1, sent(cancel).size)
    assertTrue("never made live", sent(live2).isEmpty())
    assertTrue(m.state.value.versions["refunds-1"]!![0].live)
  }

  @Test fun aLiveVersionIsNotInstalledAgain() = runTest {
    reads()
    val m = model()
    assertFalse(m.useVersion(Version(1, "n", null, t0, true), "refunds-1"))
    assertNull(m.prepareSwitch(Version(1, "n", null, t0, true), "refunds-1"))
    assertTrue(transport.requests.none { it.url.contains("/switch") })
  }

  @Test fun aVersionThatCannotGoLiveSaysSoAndTheSwitchStaysForTheOwnerToFinishOrCancel() = runTest {
    reads()
    transport.answer(switch2, 200, switching(null))
    transport.answer(live2, 409, """{"error":"not ready"}""")
    val m = model()
    assertFalse(m.useVersion(Version(2, "n", null, t0, false), "refunds-1"))
    assertEquals("Version 2 isn't live. It changed in the meantime. What's shown now is how it is.", m.state.value.versionErrors["refunds-1"])
    assertTrue(m.state.value.switchingVersion.isEmpty())
    assertTrue(sent(cancel).isEmpty())
  }

  @Test fun aSwitchThatCannotBeginSaysSo() = runTest {
    reads()
    transport.answer(switch2, 500, """{"error":"down"}""")
    val m = model()
    assertFalse(m.useVersion(Version(2, "n", null, t0, false), "refunds-1"))
    assertEquals("Version 2 can't go live now. It isn't working on our side right now. Try again later.", m.state.value.versionErrors["refunds-1"])
    assertTrue(auth.asked.isEmpty())
  }

  // MARK: Installing a version that brings a Card

  @Test fun theCardIsReadFromKiffBeforeAnythingIsSigned() = runTest {
    reads()
    transport.answer(switch2, 200, switching("dr_1"))
    transport.answer(draftGet, 200, draft())
    val m = model()
    val version = Version(2, "n", "setup", t0, false, "dr_1")
    assertEquals("dr_1", m.prepareSwitch(version, "refunds-1")!!.draft)
    val card = m.versionCard(version, "refunds-1")!!
    assertEquals("v3", card.version)
    assertEquals("https://api.kiff.dev/v1/me/agent-drafts/dr_1", sent(draftGet).single().url)
    assertTrue(auth.asked.isEmpty())
    assertTrue(sent(draftConfirm).isEmpty())
  }

  // MARK: A Card that opens a category (K4)

  /** A door Card as KIFF drafts it: it opens `irreversible`, and its scope is one address. [lines] null: KIFF sent none. */
  private fun doorDraft(lines: String? = """["Send an email · only to: sandbox-operator@desk.kiff.dev","May do what can't be undone"]""", currentOpens: Boolean = false, currentLines: String? = null) =
    """{"id":"dr_1","agent_id":"refunds-1","status":"draft","version":"v3","label":"Refunds",
        "cards":[{"grants":[{"action":"door_send_d1","title":"Send an email","opens":[{"class":"irreversible"}],
                             "resources":{"parameter":"to","values":["sandbox-operator@desk.kiff.dev"]}}]
                  ${lines?.let { ""","lines":$it""" } ?: ""}
                  ${if (currentOpens) ""","revises":"c1","current":{"grants":[{"action":"door_send_d1","opens":[{"class":"irreversible"}]}]${currentLines?.let { ""","lines":$it""" } ?: ""}}""" else ""}}]}"""

  @Test fun aVersionWhoseCardOpensACategoryIsDrawnInKiffsLinesWhichSayIt() = runTest {
    reads()
    transport.answer(switch2, 200, switching("dr_1"))
    transport.answer(draftGet, 200, doorDraft())
    val m = model()
    val version = Version(2, "n", "setup", t0, false, "dr_1")
    m.prepareSwitch(version, "refunds-1")
    val card = m.versionCard(version, "refunds-1")!!
    assertEquals(listOf(listOf("Send an email · only to: sandbox-operator@desk.kiff.dev", "May do what can't be undone")), card.cardLines)
    assertNull(m.state.value.versionErrors["refunds-1"])
  }

  @Test fun aVersionWhoseCardOpensACategoryWithoutKiffsLinesIsRefusedBeforeAnySignature() = runTest {
    reads()
    transport.answer(switch2, 200, switching("dr_1"))
    transport.answer(draftGet, 200, doorDraft(lines = null))
    val m = model()
    val version = Version(2, "n", "setup", t0, false, "dr_1")
    m.prepareSwitch(version, "refunds-1")
    assertNull(m.versionCard(version, "refunds-1"))
    assertEquals(
      "Couldn't read this version's Card. KIFF's words for this Card are missing, so it can't be approved. Nothing was approved.",
      m.state.value.versionErrors["refunds-1"],
    )
    // And the switch itself reads the draft again before signing: refused there too, with no fingerprint and no confirm.
    assertFalse(m.useVersion(version, "refunds-1", shownDraft = "v3"))
    assertTrue(auth.asked.isEmpty())
    assertTrue(sent(draftConfirm).isEmpty())
  }

  @Test fun aRevisedCardWhoseTermsNowOpenACategoryWithoutKiffsLinesIsRefusedToo() = runTest {
    reads()
    transport.answer(switch2, 200, switching("dr_1"))
    transport.answer(draftGet, 200, doorDraft(currentOpens = true))
    val m = model()
    val version = Version(2, "n", "setup", t0, false, "dr_1")
    m.prepareSwitch(version, "refunds-1")
    assertNull("the Card in force reads as opening nothing", m.versionCard(version, "refunds-1"))
    transport.answer(draftGet, 200, doorDraft(currentOpens = true, currentLines = """["Send an email","May do what can't be undone"]"""))
    assertNotNull("both worded by KIFF", m.versionCard(version, "refunds-1"))
  }

  @Test fun aCardThatOpensNothingNeedsNoLinesOfKiffs() {
    assertFalse(KiffClient.json.decodeFromString<bot.tafs.app.kiff.AgentDraft>(draft()).opensUnworded)
    assertTrue(KiffClient.json.decodeFromString<bot.tafs.app.kiff.AgentDraft>(doorDraft(lines = null)).opensUnworded)
    // A Card it retires is drawn from its terms too: one that opens a category needs KIFF's lines, like any other.
    val retires = """{"id":"dr_1","status":"draft","version":"v3","cards":[],"retires":[{"id":"c9","current":{"grants":[{"action":"door_send_d1","opens":[{"class":"irreversible"}]}]LINES}}]}"""
    assertTrue(KiffClient.json.decodeFromString<bot.tafs.app.kiff.AgentDraft>(retires.replace("LINES", "")).opensUnworded)
    assertFalse(KiffClient.json.decodeFromString<bot.tafs.app.kiff.AgentDraft>(retires.replace("LINES", ""","lines":["Send an email","May do what can't be undone"]""")).opensUnworded)
    // A grant with a purchase rule and no opening: only KIFF's lines word the rule, so without them it's refused too.
    val buys = """{"id":"dr_1","status":"draft","version":"v3","cards":[{"grants":[{"action":"browse_pay","purchase":{"mode":"ask_each_time","currency":"EUR","per_purchase":500}}]LINES}]}"""
    assertTrue(KiffClient.json.decodeFromString<bot.tafs.app.kiff.AgentDraft>(buys.replace("LINES", "")).opensUnworded)
    assertFalse(KiffClient.json.decodeFromString<bot.tafs.app.kiff.AgentDraft>(buys.replace("LINES", ""","lines":["Buys: asks you each time · up to €5 a purchase"]""")).opensUnworded)
    assertFalse("a null rule is none", KiffClient.json.decodeFromString<bot.tafs.app.kiff.AgentDraft>(buys.replace("{\"mode\":\"ask_each_time\",\"currency\":\"EUR\",\"per_purchase\":500}", "null").replace("LINES", "")).opensUnworded)
    // A Card scoped to named values says whom only in KIFF's lines: without them, the app's own would read as acting on anything.
    val scoped = """{"id":"dr_1","status":"draft","version":"v3","cards":[{"grants":[{"action":"read_rows","resources":{"parameter":"spreadsheet_id","values":["1AbC"]}}]LINES}]}"""
    assertTrue(KiffClient.json.decodeFromString<bot.tafs.app.kiff.AgentDraft>(scoped.replace("LINES", "")).opensUnworded)
    assertFalse(KiffClient.json.decodeFromString<bot.tafs.app.kiff.AgentDraft>(scoped.replace("LINES", ""","lines":["Read rows · only when spreadsheet_id is 1AbC"]""")).opensUnworded)
    // Signed already: read as it is, since nothing more is signed on it.
    assertFalse(KiffClient.json.decodeFromString<bot.tafs.app.kiff.AgentDraft>(doorDraft(lines = null).replace("\"status\":\"draft\"", "\"status\":\"confirmed\"")).let { !it.signed && it.opensUnworded })
  }

  /**
   * KIFF's lines on a signing screen are drawn as the Card in force draws them: no direction character (U+202E and the rest), so
   * a name in a line can't reorder how an amount beside it reads, and a line left blank dropped. Lines that are only blanks or
   * direction marks are none: a Card that moves money is then refused as unworded, never signed with nothing drawn.
   */
  @Test fun kiffsDraftLinesAreDrawnWithNoDirectionCharacter() {
    val card = """{"id":"dr_d","status":"draft","version":"v1","cards":[{"grants":[{"action":"browse_pay_h1","title":"Pay a checkout","opens":[{"class":"money"}],"purchase":{"mode":"ask_each_time","currency":"EUR","per_purchase":500}}],"lines":LINES}]}"""
    val shown = KiffClient.json.decodeFromString<AgentDraft>(card.replace("LINES", """["May move money","Buys: up to €5 a purchase at \u202eelpmaxe.pohs\u202c"," ","\u2066\u2069"]"""))
    assertFalse(shown.opensUnworded)
    assertEquals(listOf(listOf("May move money", "Buys: up to €5 a purchase at elpmaxe.pohs")), shown.cardLines)
    assertFalse(shown.cardLines.flatten().joinToString("").codePoints().anyMatch { bot.tafs.app.kiff.KiffMapping.isDirection(it) })
    val blank = KiffClient.json.decodeFromString<AgentDraft>(card.replace("LINES", """[" ","\u202e"]"""))
    assertTrue("a Card that moves money with no line of KIFF's to draw", blank.opensUnworded)
  }

  /** A version with a Card, ready to install: its switch, its draft, the confirm and the live answer. */
  private fun cardInstall() {
    reads()
    transport.answer(switch2, 200, switching("dr_1"))
    transport.answer(draftGet, 200, draft())
    transport.answer(draftConfirm, 200, draft("confirmed"))
    transport.answer(live2, 200, """{"live":2}""")
    transport.answer(versions, 200, state(v1(false), v2(true, false)))
  }

  private val alertTarget = "POST /v1/me/alert-targets"
  private val alertsKept = "GET /v1/alerts"
  private val keepAlerts = "POST /v1/alerts"

  @Test fun theConfirmedInstallKeepsKiffsAlertTargetWhenTafsCloudHasNone() = runTest {
    cardInstall()
    transport.answer(alertsKept, 200, """{"alerts":false}""")
    transport.answer(alertTarget, 200, """{"id":"tgt_1","signing_secret":"whsec_abcdefghijklmnopqrstuvwxyz0123"}""")
    transport.answer(keepAlerts, 200, """{"alerts":true}""")
    val m = model()
    assertTrue(m.useVersion(Version(2, "n", "setup", t0, false, "dr_1"), "refunds-1", shownDraft = "v3"))
    assertEquals("one fingerprint, the Card's: the alert target asks for none", listOf("Use version 2 of Refunds, with its Card"), auth.asked)
    val order = transport.requests.map { it.method + " " + java.net.URI(it.url).path }
    assertTrue(order.indexOf(draftConfirm) < order.indexOf(alertsKept))
    assertTrue(order.indexOf(alertsKept) < order.indexOf(alertTarget))
    assertTrue(order.indexOf(alertTarget) < order.indexOf(keepAlerts))
    // A setup call, signed by this phone's device key, never the approval key.
    val reg = sent(alertTarget).single()
    val parts = reg.headers.getValue("KIFF-Device-Signature").split(",")
    val message = KiffClient.requestMessage("t_01", "POST", "/v1/me/alert-targets", reg.body!!, parts[0].removePrefix("t="))
    assertTrue(verifies(signer.publicKeyDER, message, parts[1].removePrefix("v1=")))
    // The secret is handed to tafs cloud, and kept nowhere once it took it.
    assertTrue(String(sent(keepAlerts).single().body!!).contains("whsec_abcdefghijklmnopqrstuvwxyz0123"))
    assertTrue(m.state.value.versions["refunds-1"]!![1].live)
  }

  private suspend fun installRegistersNothingWhenAlertsRead(status: Int, body: String) {
    cardInstall()
    transport.answer(alertsKept, status, body)
    val m = model()
    assertTrue(m.useVersion(Version(2, "n", "setup", t0, false, "dr_1"), "refunds-1", shownDraft = "v3"))
    assertTrue("asked: $body", sent(alertsKept).isNotEmpty())
    assertTrue("nothing registered: $body", sent(alertTarget).isEmpty())
    assertTrue(sent(keepAlerts).isEmpty())
  }

  @Test fun anAlertTargetTafsCloudKeepsAlreadyIsNotRegisteredAgain() = runTest {
    installRegistersNothingWhenAlertsRead(200, """{"alerts":true}""")
  }

  @Test fun anAlertsAnswerThatCannotBeReadRegistersNothing() = runTest {
    installRegistersNothingWhenAlertsRead(503, """{"error":"unavailable"}""")
  }

  @Test fun anAlertTargetThatFailsNeverFailsTheInstall() = runTest {
    cardInstall()
    transport.answer(alertsKept, 200, """{"alerts":false}""")
    transport.answer(alertTarget, 500, """{"error":"down"}""")
    val m = model()
    assertTrue(m.useVersion(Version(2, "n", "setup", t0, false, "dr_1"), "refunds-1", shownDraft = "v3"))
    assertTrue(m.state.value.versions["refunds-1"]!![1].live)
    assertNull(m.state.value.versionErrors["refunds-1"])
    assertTrue(sent(keepAlerts).isEmpty())
  }

  /** A hand-off this phone can't keep (its store refuses) neither fails the install nor stops the secret reaching tafs cloud. */
  @Test fun aHandoffThePhoneCannotKeepNeverFailsTheInstall() = runTest {
    cardInstall()
    transport.answer(alertsKept, 200, """{"alerts":false}""")
    transport.answer(alertTarget, 200, """{"id":"tgt_1","signing_secret":"whsec_abcdefghijklmnopqrstuvwxyz0123"}""")
    transport.answer(keepAlerts, 200, """{"alerts":true}""")
    val refusing = object : bot.tafs.app.kiff.SecretStore by secrets {
      override fun save(value: String, account: String) {
        if (account == AppModel.HANDOFF) error("store refused") else secrets.save(value, account)
      }
    }
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    val m = testModel(auth = auth, transport = transport, secrets = refusing, signer = signer, clock = { t0 }, start = false).also { it.restore() }
    assertTrue(m.useVersion(Version(2, "n", "setup", t0, false, "dr_1"), "refunds-1", shownDraft = "v3"))
    assertTrue(m.state.value.versions["refunds-1"]!![1].live)
    assertNull(m.state.value.versionErrors["refunds-1"])
    assertTrue(String(sent(keepAlerts).single().body!!).contains("whsec_abcdefghijklmnopqrstuvwxyz0123"))
  }

  @Test fun aVersionWithACardIsConfirmedInKiffByTheApprovalKeyOnTheDraftTheOwnerSawThenMadeLive() = runTest {
    reads()
    transport.answer(switch2, 200, switching("dr_1"))
    transport.answer(draftGet, 200, draft())
    transport.answer(draftConfirm, 200, draft("confirmed"))
    transport.answer(live2, 200, """{"live":2}""")
    transport.answer(versions, 200, state(v1(false), v2(true, false)))
    val m = model()
    assertTrue(m.useVersion(Version(2, "n", "setup", t0, false, "dr_1"), "refunds-1", shownDraft = "v3"))
    assertEquals(listOf("Use version 2 of Refunds, with its Card"), auth.asked)
    val confirm = sent(draftConfirm).single()
    assertEquals("https://api.kiff.dev/v1/me/agent-drafts/dr_1/confirm", confirm.url)
    assertEquals("v3", KiffClient.json.parseToJsonElement(String(confirm.body!!)).jsonObject.getValue("version").jsonPrimitive.content)
    val parts = confirm.headers.getValue("KIFF-Device-Signature").split(",")
    val at = parts[0].removePrefix("t=")
    val message = KiffClient.requestMessage("t_01", "POST", "/v1/me/agent-drafts/dr_1/confirm", confirm.body, at)
    assertTrue("it issues Cards: the approval key signs it", verifies(signer.approvalPublicKeyDER, message, parts[1].removePrefix("v1=")))
    assertFalse(verifies(signer.publicKeyDER, message, parts[1].removePrefix("v1=")))
    val order = transport.requests.map { it.method + " " + java.net.URI(it.url).path }
    assertTrue(order.indexOf("POST /v1/me/agent-drafts/dr_1/confirm") < order.indexOf("POST /v1/tafs/taf_1/versions/2/live"))
    assertTrue(m.state.value.versions["refunds-1"]!![1].live)
  }

  @Test fun aVersionWithACardAndNothingShownSignsNothing() = runTest {
    reads()
    transport.answer(switch2, 200, switching("dr_1"))
    val m = model()
    assertFalse(m.useVersion(Version(2, "n", "setup", t0, false, "dr_1"), "refunds-1", shownDraft = null))
    assertTrue(auth.asked.isEmpty())
    assertTrue(sent(draftConfirm).isEmpty())
    assertTrue(sent(live2).isEmpty())
  }

  @Test fun aCardThatChangedSinceItWasShownIsPutBackOnScreenAndNothingIsSigned() = runTest {
    reads()
    transport.answer(switch2, 200, switching("dr_1"))
    transport.answer(draftGet, 200, draft(version = "v4"))
    transport.answer(cancel, 200, """{"cancelled":true}""")
    transport.answer(versions, 200, state(v1(true), v2(false, true)))
    val m = model()
    assertFalse(m.useVersion(Version(2, "n", "setup", t0, false, "dr_1"), "refunds-1", shownDraft = "v3"))
    assertEquals("v4", m.state.value.changedVersionCards["refunds-1"]!!.version)
    assertEquals(VersionWords.OUT_OF_DATE_CARD, m.state.value.versionErrors["refunds-1"])
    assertTrue(auth.asked.isEmpty())
    assertTrue(sent(draftConfirm).isEmpty())
    assertEquals("the switch is dropped: the taf runs again", 1, sent(cancel).size)
  }

  @Test fun aCardKiffAlreadyHasIsNotConfirmedAgainAndOnlyTheOwnersPresenceIsAsked() = runTest {
    reads()
    transport.answer(switch2, 200, switching("dr_1"))
    transport.answer(draftGet, 200, draft("confirmed"))
    transport.answer(live2, 200, """{"live":2}""")
    transport.answer(versions, 200, state(v1(false), v2(true, false)))
    val m = model()
    assertTrue(m.useVersion(Version(2, "n", "setup", t0, false, "dr_1"), "refunds-1", shownDraft = "v3"))
    assertEquals(listOf("Use version 2 of Refunds"), auth.asked)
    assertTrue(sent(draftConfirm).isEmpty())
  }

  /**
   * A Card KIFF has confirmed already sends `…/live` unsigned (presence only). Where tafs cloud finds no Card to go by and asks
   * for the signature (403 `signature_required`), the install is sent once more, signed by the approval key: never left refused.
   */
  @Test fun aConfirmedCardsInstallThatTafsCloudAsksToSignIsSentOnceMoreSigned() = runTest {
    reads()
    transport.answer(switch2, 200, switching("dr_1"))
    transport.answer(draftGet, 200, draft("confirmed"))
    transport.answer(live2, 403, """{"error":"This version installs only once you confirm it with your screen lock.","code":"signature_required"}""")
    transport.answer(live2, 200, """{"live":2}""")
    transport.answer(versions, 200, state(v1(false), v2(true, false)))
    val m = model()
    assertTrue(m.useVersion(Version(2, "n", "setup", t0, false, "dr_1"), "refunds-1", shownDraft = "v3"))
    assertEquals(2, sent(live2).size)
    assertNull("the first is sent as before", sent(live2)[0].headers["KIFF-Device-Signature"])
    // Signed by the approval key over that request and its exact body: a presence key's signature would be refused again.
    val retry = sent(live2)[1]
    val parts = retry.headers.getValue("KIFF-Device-Signature").split(",")
    val message = KiffClient.requestMessage("t_01", "POST", "/v1/tafs/taf_1/versions/2/live", retry.body!!, parts[0].removePrefix("t="))
    assertTrue("the approval key signs the second", verifies(signer.approvalPublicKeyDER, message, parts[1].removePrefix("v1=")))
    assertEquals(listOf("Use version 2 of Refunds", "Use version 2 of Refunds"), auth.asked)
    assertNull(m.state.value.versionErrors["refunds-1"])
  }

  @Test fun aCardAMomentOldKiffRefusesIsDraftedAgain() = runTest {
    reads()
    transport.answer(switch2, 200, switching("dr_1"))
    transport.answer(draftGet, 200, draft())
    transport.answer(draftConfirm, 409, """{"error":"card changed","reason":"card_revised"}""")
    val m = model()
    assertFalse(m.useVersion(Version(2, "n", "setup", t0, false, "dr_1"), "refunds-1", shownDraft = "v3"))
    assertEquals(2, m.state.value.staleVersionCards["refunds-1"])
    assertTrue(m.state.value.versionErrors["refunds-1"]!!.startsWith("Version 2's Card is out of date"))
    assertTrue(sent(live2).isEmpty())
  }

  @Test fun anyOtherRefusalLeavesTheSwitchBegunAndSaysNothingWentLive() = runTest {
    reads()
    transport.answer(switch2, 200, switching("dr_1"))
    transport.answer(draftGet, 200, draft())
    transport.answer(draftConfirm, 500, """{"error":"kiff is down"}""")
    val m = model()
    assertFalse(m.useVersion(Version(2, "n", "setup", t0, false, "dr_1"), "refunds-1", shownDraft = "v3"))
    assertEquals(
      "Installing version 2 didn't finish: KIFF didn't confirm its Card. It isn't working on our side right now. Try again later. Your taf doesn't run until you finish or cancel it.",
      m.state.value.versionErrors["refunds-1"],
    )
    assertNull(m.state.value.staleVersionCards["refunds-1"])
    assertTrue(sent(live2).isEmpty())
    assertTrue(sent(cancel).isEmpty())
  }

  @Test fun anOwnerWhoBacksOutBeforeTheCardChangesDropsTheSwitch() = runTest {
    reads()
    auth.confirms = false
    transport.answer(switch2, 200, switching("dr_1"))
    transport.answer(draftGet, 200, draft())
    transport.answer(cancel, 200, """{"cancelled":true}""")
    transport.answer(versions, 200, state(v1(true), v2(false, true)))
    val m = model()
    assertFalse(m.useVersion(Version(2, "n", "setup", t0, false, "dr_1"), "refunds-1", shownDraft = "v3"))
    assertTrue(sent(draftConfirm).isEmpty())
    assertEquals(1, sent(cancel).size)
  }

  @Test fun aSessionThatCannotSignForThePhoneDropsTheSwitchInsteadOfLeavingTheTafStopped() = runTest {
    reads()
    transport.answer(switch2, 200, switching("dr_1"))
    transport.answer(cancel, 200, """{"cancelled":true}""")
    transport.answer(versions, 200, state(v1(true), v2(false, true)))
    val m = model(keyed = false)
    assertFalse(m.useVersion(Version(2, "n", "setup", t0, false, "dr_1"), "refunds-1", shownDraft = "v3"))
    assertEquals("Sign in with KIFF again: this sign-in can't sign for the phone.", m.state.value.versionErrors["refunds-1"])
    assertEquals(1, sent(cancel).size)
    assertTrue(auth.asked.isEmpty())
  }

  // MARK: A run in the way, and cancelling

  @Test fun aRunInTheWayIsSaidInTafsCloudsWordsWithTheOneStepThatClearsIt() = runTest {
    reads()
    val words = "Version 2 can't go live while a task waits on your answer. Stop it and install, or wait until it's done."
    transport.answer(switch2, 409, """{"error":"a run is going","words":"$words","blocking":[{"run":"r1","session":"s1","status":"PAUSED","trigger":"chat"}]}""")
    val m = model()
    assertNull(m.prepareSwitch(Version(2, "n", null, t0, false), "refunds-1"))
    assertEquals(2, m.state.value.blockedInstalls["refunds-1"])
    assertEquals(words, m.state.value.versionErrors["refunds-1"])
  }

  @Test fun aRunInTheWayWithoutWordsSaysTheVersionCantGoLiveNow() = runTest {
    reads()
    transport.answer(switch2, 409, """{"error":"a run is going","blocking":[{"run":"r1","session":"s1","status":"RUNNING","trigger":"chat"}]}""")
    val m = model()
    assertNull(m.prepareSwitch(Version(2, "n", null, t0, false), "refunds-1"))
    assertEquals(2, m.state.value.blockedInstalls["refunds-1"])
    assertTrue(m.state.value.versionErrors["refunds-1"]!!.startsWith("Version 2 can't go live now. "))
  }

  @Test fun stoppingWhatIsInTheWayAsksTafsCloudToStopIt() = runTest {
    reads()
    transport.answer(switch2, 200, switching(null))
    val m = model()
    m.prepareSwitch(Version(2, "n", null, t0, false), "refunds-1", stopBlocking = true)
    assertEquals("true", KiffClient.json.parseToJsonElement(String(sent(switch2).single().body!!)).jsonObject.getValue("stop_blocking").jsonPrimitive.content)
    assertTrue(m.state.value.blockedInstalls.isEmpty())
  }

  /**
   * Stopping what's in the way stopped a task that waited on the owner's answer (the owner's panel test, 23 Nov): tafs cloud's
   * words say so, and the chat ends with Run again on the stopped session's last message, never sent by itself.
   */
  @Test fun aSwitchThatStoppedAWaitingTaskSaysSoAndOffersRunAgain() = runTest {
    reads()
    transport.answer("GET /v1/tafs/taf_1/conversation", 200, """{"messages":[{"at":"2026-10-28T08:50:00Z","from":"owner","text":"Search for lighthouse","session":"sess_p"},{"at":"2026-10-28T08:40:00Z","from":"owner","text":"An older one","session":"sess_old"}]}""")
    val words = "Installing this version stopped the task that was waiting on your answer: its held call was withdrawn and its message didn't run. You can send it again."
    transport.answer(switch2, 200, """{"switching":{"n":2,"draft":null,"at":"2026-10-28T09:00:00Z"},"stopped":[{"run":"run_p","session":"sess_p"}],"words":"$words"}""")
    val m = model()
    m.loadChat("refunds-1")
    m.prepareSwitch(Version(2, "n", null, t0, false), "refunds-1", stopBlocking = true)
    assertEquals(words, m.state.value.lastError)
    assertEquals(bot.tafs.app.model.ChatEnd.Failed("Search for lighthouse", emptyList(), words), m.state.value.chatEnded["refunds-1"])
    assertTrue("nothing is sent again by itself", sent("POST /v1/tafs/taf_1/messages").isEmpty() && sent("POST /v1/tafs/taf_1/messages/stream").isEmpty())
    // Nothing waiting stopped: nothing said, as before.
    transport.answer(switch2, 200, switching(null))
    val quiet = model()
    quiet.prepareSwitch(Version(2, "n", null, t0, false), "refunds-1", stopBlocking = true)
    assertNull(quiet.state.value.lastError)
    assertNull(quiet.state.value.chatEnded["refunds-1"])
  }

  @Test fun cancellingASwitchDropsItAndReadsTheVersionsAgain() = runTest {
    reads()
    transport.answer(cancel, 200, """{"cancelled":true}""")
    transport.answer(versions, 200, state(v1(true), v2(false, true)))
    val m = model()
    m.cancelSwitch("refunds-1")
    assertEquals(1, sent(cancel).size)
    assertEquals(2, m.state.value.versions["refunds-1"]!!.size)
    assertTrue(m.state.value.switches.isEmpty())
    assertNull("a plain cancel says nothing", m.state.value.versionErrors["refunds-1"])
  }

  @Test fun aCancelThatKeepsTheConfirmedCardSaysWhyInTafsCloudsWords() = runTest {
    val why = "Version 2 isn't installed: its scheduled check reads something none of this taf's connections reaches now. " +
      "The Card you confirmed for it stays."
    reads()
    transport.answer(cancel, 200, """{"cancelled":true,"card_kept":true,"words":"$why"}""")
    transport.answer(versions, 200, state(v1(true), v2(false, true)))
    val m = model()
    m.cancelSwitch("refunds-1")
    assertEquals(1, sent(cancel).size)
    // The versions are read again, and the words outlast that read, which clears the taf's version error when it loads.
    assertTrue(m.state.value.switches.isEmpty())
    assertEquals(why, m.state.value.versionErrors["refunds-1"])
  }

  @Test fun blankCancelWordsDrawNothing() = runTest {
    reads()
    transport.answer(cancel, 200, """{"cancelled":true,"card_kept":false,"words":"  "}""")
    transport.answer(versions, 200, state(v1(true), v2(false, true)))
    val m = model()
    m.cancelSwitch("refunds-1")
    assertNull(m.state.value.versionErrors["refunds-1"])
  }

  // MARK: A check that moves onto a new connection as the version goes live

  private val moved = """{"tool":"list_client_invoices_ccc3","grant":"grt_ddd4x","words":"Check: List client invoices"}"""
  private fun switchingMoved(checkMoved: String) =
    """{"switching":{"n":2,"draft":"dr_1","at":"2026-10-28T09:00:00Z"},"check_moved":$checkMoved}"""
  private fun liveBody() = KiffClient.json.parseToJsonElement(String(sent(live2).single().body!!)).jsonObject

  @Test fun theReadTheSwitchShowedIsCarriedBackWithTheInstallAndForgottenOnceLive() = runTest {
    reads()
    // The switch says where the check moves; asked again by the install (a switch under way), it answers the switch alone.
    transport.answer(switch2, 200, switchingMoved(moved))
    transport.answer(switch2, 200, switching("dr_1"))
    transport.answer(draftGet, 200, draft())
    transport.answer(draftConfirm, 200, draft("confirmed"))
    transport.answer(live2, 200, """{"live":2}""")
    transport.answer(versions, 200, state(v1(false), v2(true, false)))
    val m = model()
    val v2 = Version(2, "n", "setup", t0, false, "dr_1")
    m.prepareSwitch(v2, "refunds-1")
    assertEquals("Check: List client invoices", m.state.value.movedCheck("refunds-1", 2)?.words)
    assertNull("another version's install carries nothing", m.state.value.movedCheck("refunds-1", 3))
    assertTrue(m.useVersion(v2, "refunds-1", shownDraft = "v3"))
    val check = liveBody().getValue("check").jsonObject
    assertEquals("list_client_invoices_ccc3", check.getValue("tool").jsonPrimitive.content)
    assertEquals("grt_ddd4x", check.getValue("grant").jsonPrimitive.content)
    assertEquals("the words stay the screen's, never sent", setOf("tool", "grant"), check.keys)
    assertNull(m.state.value.movedCheck("refunds-1", 2))
  }

  @Test fun aSwitchThatSaysNothingAboutTheCheckInstallsCarryingNothing() = runTest {
    reads()
    transport.answer(switch2, 200, switching("dr_1"))
    transport.answer(draftGet, 200, draft())
    transport.answer(draftConfirm, 200, draft("confirmed"))
    transport.answer(live2, 200, """{"live":2}""")
    transport.answer(versions, 200, state(v1(false), v2(true, false)))
    val m = model()
    assertTrue(m.useVersion(Version(2, "n", "setup", t0, false, "dr_1"), "refunds-1", shownDraft = "v3"))
    assertFalse(liveBody().containsKey("check"))
  }

  @Test fun aMovedCheckMissingAPartOrInAnotherShapeReadsAsNoneAndTheSwitchStillReads() = runTest {
    for (odd in listOf("\"list_client_invoices_ccc3\"", """{"tool":"list_client_invoices_ccc3","words":"Check: List client invoices"}""", """{"tool":"","grant":"grt_1","words":"x"}""")) {
      transport.reset()
      reads()
      transport.answer(switch2, 200, switchingMoved(odd))
      val m = model()
      assertEquals(odd, 2, m.prepareSwitch(Version(2, "n", "setup", t0, false, "dr_1"), "refunds-1")?.n)
      assertNull(odd, m.state.value.movedCheck("refunds-1", 2))
    }
  }

  @Test fun cancellingForgetsWhereTheCheckWasToMove() = runTest {
    reads()
    transport.answer(switch2, 200, switchingMoved(moved))
    transport.answer(cancel, 200, """{"cancelled":true}""")
    transport.answer(versions, 200, state(v1(true), v2(false, true)))
    val m = model()
    m.prepareSwitch(Version(2, "n", "setup", t0, false, "dr_1"), "refunds-1")
    m.cancelSwitch("refunds-1")
    assertNull(m.state.value.movedCheck("refunds-1", 2))
  }

  // MARK: A check that couldn't move after the switch, and Move the check

  private val notMoved =
    """{"words":"Version 2 is live, but its check still reads the removed connection.","retry":{"label":"Move the check","check":{"tool":"list_client_invoices_ccc3","grant":"grt_ddd4x"}}}"""

  /** Version 2, no Card, made live; tafs cloud answers [live] for it. */
  private suspend fun liveWith(live: String): AppModel {
    reads()
    transport.answer(versions, 200, state(v1(true), v2(false, false)))
    transport.answer(switch2, 200, switching(null))
    transport.answer(live2, 200, live)
    transport.answer(versions, 200, state(v1(false), v2(true, false)))
    val m = model()
    m.loadVersions("refunds-1")
    val version = m.state.value.versions["refunds-1"]!![1]
    m.prepareSwitch(version, "refunds-1")
    assertTrue(m.useVersion(version, "refunds-1"))
    return m
  }

  @Test fun aVersionLiveWhoseCheckDidntMoveKeepsTafsCloudsWordsAndMoveTheCheck() = runTest {
    val m = liveWith("""{"live":2,"check_not_moved":$notMoved}""")
    val (n, kept) = m.state.value.checkNotMoved("refunds-1")!!
    assertEquals(2, n)
    assertEquals("Version 2 is live, but its check still reads the removed connection.", kept.words)
    assertEquals("Move the check", kept.label)
    assertTrue("the version is live all the same", m.state.value.versions["refunds-1"]!![1].live)
  }

  @Test fun moveTheCheckSendsTheSameReadBackToTheLiveVersionAndForgetsItOnceMoved() = runTest {
    val m = liveWith("""{"live":2,"check_not_moved":$notMoved}""")
    val switches = sent(switch2).size
    transport.answer(live2, 200, """{"live":2,"check_moved":$moved}""")
    assertTrue(m.moveCheck("refunds-1"))
    val bodies = sent(live2).map { KiffClient.json.parseToJsonElement(String(it.body!!)).jsonObject }
    assertEquals("the install, then Move the check", 2, bodies.size)
    val check = bodies[1].getValue("check").jsonObject
    assertEquals("list_client_invoices_ccc3", check.getValue("tool").jsonPrimitive.content)
    assertEquals("grt_ddd4x", check.getValue("grant").jsonPrimitive.content)
    assertEquals("only the read goes back, never the words", setOf("tool", "grant"), check.keys)
    assertEquals("no switch asked again", switches, sent(switch2).size)
    assertNull(m.state.value.checkNotMoved("refunds-1"))
  }

  @Test fun moveTheCheckThatStillFailsKeepsTheButton() = runTest {
    val m = liveWith("""{"live":2,"check_not_moved":$notMoved}""")
    transport.answer(live2, 200, """{"live":2,"check_not_moved":$notMoved}""")
    assertFalse(m.moveCheck("refunds-1"))
    assertEquals("Move the check", m.state.value.checkNotMoved("refunds-1")?.second?.label)
  }

  @Test fun moveTheCheckOnAReadThatChangedSaysTafsCloudsWordsAndDropsTheButton() = runTest {
    val m = liveWith("""{"live":2,"check_not_moved":$notMoved}""")
    val words = "What the check reads changed. Install the version again to see it."
    transport.answer(live2, 409, """{"error":"check_changed","words":"$words"}""")
    assertFalse(m.moveCheck("refunds-1"))
    assertNull(m.state.value.checkNotMoved("refunds-1"))
    assertEquals(words, m.state.value.versionErrors["refunds-1"])
  }

  @Test fun moveTheCheckThatFailsOtherwiseKeepsTheButtonAndSaysWhy() = runTest {
    val m = liveWith("""{"live":2,"check_not_moved":$notMoved}""")
    transport.answer(live2, 500, """{"error":"internal"}""")
    assertFalse(m.moveCheck("refunds-1"))
    assertEquals("Move the check", m.state.value.checkNotMoved("refunds-1")?.second?.label)
    assertTrue(m.state.value.versionErrors["refunds-1"] != null)
  }

  /** Another device made another version live: the next read of the versions drops Move the check, and a tap sends nothing. */
  @Test fun moveTheCheckGoesOnceTheVersionIsNoLongerLive() = runTest {
    val m = liveWith("""{"live":2,"check_not_moved":$notMoved}""")
    val asked = sent(live2).size
    transport.answer(versions, 200, state(v1(true), v2(false, false)))
    m.loadVersions("refunds-1")
    assertNull(m.state.value.checkNotMoved("refunds-1"))
    assertFalse(m.moveCheck("refunds-1"))
    assertEquals("nothing sent to …/live", asked, sent(live2).size)
  }

  /** A switch under way is no live version to move a check on: the button goes too. */
  @Test fun moveTheCheckGoesWhileASwitchIsUnderWay() = runTest {
    val m = liveWith("""{"live":2,"check_not_moved":$notMoved}""")
    transport.answer(versions, 200, state(v1(false), v2(true, false), switching = """{"n":1,"draft":null,"at":"2026-10-28T09:00:00Z"}"""))
    m.loadVersions("refunds-1")
    assertNull(m.state.value.checkNotMoved("refunds-1"))
  }

  /** While the version stays live, a read of the versions keeps the button. */
  @Test fun moveTheCheckStaysWhileTheVersionIsLive() = runTest {
    val m = liveWith("""{"live":2,"check_not_moved":$notMoved}""")
    transport.answer(versions, 200, state(v1(false), v2(true, false)))
    m.loadVersions("refunds-1")
    assertEquals("Move the check", m.state.value.checkNotMoved("refunds-1")?.second?.label)
  }

  @Test fun aLiveAnswerWithNothingToMoveLeavesNoButtonAndAnOddOneReadsAsNone() = runTest {
    for (live in listOf(
      """{"live":2}""",
      """{"live":2,"check_not_moved":"broken"}""",
      """{"live":2,"check_not_moved":{"words":"x","retry":{"label":"Move the check"}}}""",
      """{"live":2,"check_not_moved":{"words":"","retry":{"label":"Move the check","check":{"tool":"t","grant":"g"}}}}""",
      """not json""",
    )) {
      transport.reset()
      val m = liveWith(live)
      assertNull(live, m.state.value.checkNotMoved("refunds-1"))
      assertFalse(live, m.moveCheck("refunds-1"))
    }
  }

  // MARK: What KIFF and tafs cloud send, and the words

  @Test fun aDraftsCardsReadInTheOwnersWordsNowAndAfter() {
    val d = KiffClient.json.decodeFromString<AgentDraft>(draft())
    val card = d.cards!!.single()
    assertEquals(listOf("Refund a payment: up to ${Money.of(10000, "EUR", 2).formatted} each", "${Money.of(100000, "EUR", 2).formatted} in total a day"), d.cardLines.single())
    assertEquals(listOf("Refund a payment: up to ${Money.of(5000, "EUR", 2).formatted} each"), card.current!!.lines)
    assertFalse(card.isUnchanged)
    assertEquals("c1", card.revises)
    assertFalse(d.confirmed)
    assertTrue(KiffClient.json.decodeFromString<AgentDraft>(draft("confirmed")).confirmed)
  }

  @Test fun aCountIsCallsAndABareNumberStaysBare() {
    val card = KiffClient.json.decodeFromString<DraftCard>(
      """{"grants":[{"action":"list_charges","per_action_max":[{"quantity":"count","max":5}]}],"aggregates":[{"quantity":"count","limit":1,"window":"day"},{"quantity":"count","limit":20,"window":"week"}]}""",
    )
    assertEquals(listOf("list charges: up to 5 each", "1 call a day", "20 calls a week"), card.lines)
  }

  private fun asking(onExceed: String?, count: Long, window: String = "day") = KiffClient.json.decodeFromString<DraftCard>(
    """{"grants":[{"action":"create_refund","title":"Refund a payment","per_action_max":[{"quantity":"sum(amount)","max":4000,"unit":"USD","scale":2}]}],
        "aggregates":[{"quantity":"sum(amount)","limit":30000,"window":"$window","unit":"USD","scale":2},{"quantity":"count","limit":$count,"window":"$window"}]
        ${onExceed?.let { ""","on_exceed":"$it"""" } ?: ""}}""",
  )

  @Test fun aCardThatAsksPastItsLimitsSaysSoOnEveryLine() {
    val each = Money.of(4000, "USD", 2).formatted
    val total = Money.of(30000, "USD", 2).formatted
    for ((window, words) in listOf("day" to "a day", "week" to "a week", "month" to "a month")) {
      assertEquals(
        listOf("Refund a payment: up to $each each; more asks you first", "$total in total $words, then it asks you", "Each call asks you first"),
        asking("owner", 0, window).lines,
      )
      assertEquals("1 call $words, then it asks you", asking("owner", 1, window).lines.last())
      assertEquals("20 calls $words, then it asks you", asking("owner", 20, window).lines.last())
    }
  }

  @Test fun aCardThatRefusesPastItsLimitsOrDoesntSayReadsAsBefore() {
    val each = Money.of(4000, "USD", 2).formatted
    val total = Money.of(30000, "USD", 2).formatted
    for (onExceed in listOf("refuse", null, "something_new")) {
      assertEquals(listOf("Refund a payment: up to $each each", "$total in total a day", "0 calls a day"), asking(onExceed, 0).lines)
      assertEquals("1 call a day", asking(onExceed, 1).lines.last())
      assertEquals("20 calls a day", asking(onExceed, 20).lines.last())
    }
  }

  @Test fun twoGrantsThatReadAlikeNeverShowTheirToolIds() {
    // The same tool through two of planque's grants: its ids differ only by planque's own suffix ("…_aaa1", "…_aaa1_bbb2"). The
    // owner reads the tool's name, once where the terms are the same, and by its terms where they differ; never an id.
    val same = KiffClient.json.decodeFromString<DraftCard>(
      """{"grants":[{"action":"list_client_invoices_aaa1","title":"List client invoices"},{"action":"list_client_invoices_aaa1_bbb2","title":"List client invoices"}]}""",
    )
    assertEquals(listOf("List client invoices"), same.lines)
    val differ = KiffClient.json.decodeFromString<DraftCard>(
      """{"grants":[{"action":"list_client_invoices_aaa1","title":"List client invoices","per_action_max":[{"quantity":"count","max":5}]},
          {"action":"list_client_invoices_aaa1_bbb2","title":"List client invoices"}]}""",
    )
    assertEquals(listOf("List client invoices: up to 5 each", "List client invoices"), differ.lines)
    // Across two Cards read together, too.
    val draft = KiffClient.json.decodeFromString<AgentDraft>(
      """{"id":"d1","version":"1","cards":[{"grants":[{"action":"list_client_invoices_aaa1","title":"List client invoices"}]},
          {"grants":[{"action":"list_client_invoices_aaa1_bbb2","title":"List client invoices"}]}]}""",
    )
    assertEquals(listOf(listOf("List client invoices"), listOf("List client invoices")), draft.cardLines)
    assertTrue((same.lines + differ.lines + draft.cardLines.flatten()).none { "aaa1" in it || "bbb2" in it })
  }

  @Test fun twoToolsUnderOneNameAreStillToldApartByTheirWords() {
    // Under one name, two tools whose words after it are real words, not planque's four-character suffixes, read apart.
    val card = KiffClient.json.decodeFromString<DraftCard>(
      """{"grants":[{"action":"send_email","title":"Send"},{"action":"send_sms","title":"Send"}]}""",
    )
    assertEquals(listOf("Send · send email", "Send · send sms"), card.lines)
    assertFalse(DraftCard.onlyPlanqueSuffix("Send", "send email"))
    assertTrue(DraftCard.onlyPlanqueSuffix("List client invoices", "list client invoices aaa1 bbb2"))
    assertFalse(DraftCard.onlyPlanqueSuffix("List client invoices", "list client invoices"))
  }

  @Test fun kiffsOwnLinesAreShownAsTheyCome() {
    val card = KiffClient.json.decodeFromString<DraftCard>(
      """{"on_exceed":"owner","aggregates":[{"quantity":"count","limit":0,"window":"day"}],"lines":["Each call asks you first, in KIFF's words"],
          "current":{"aggregates":[{"quantity":"count","limit":20,"window":"day"}],"lines":["20 calls a day"]}}""",
    )
    assertEquals(listOf("Each call asks you first, in KIFF's words"), card.lines)
    assertEquals(listOf("Each call asks you first, in KIFF's words"), card.lines(setOf("anything")))
    assertEquals(listOf("20 calls a day"), card.current!!.lines)
  }

  @Test fun aRevisionReadsEachSidesOwnPolicyNowAndAfter() {
    val card = KiffClient.json.decodeFromString<DraftCard>(
      """{"revises":"c1","on_exceed":"owner","aggregates":[{"quantity":"count","limit":0,"window":"day"}],
          "current":{"on_exceed":"refuse","aggregates":[{"quantity":"count","limit":20,"window":"day"}]}}""",
    )
    assertEquals(listOf("Each call asks you first"), card.lines)
    assertEquals(listOf("20 calls a day"), card.current!!.lines)
  }

  // KIFF's draft has one Card per tool: five "A new Card" panels read as five Cards to approve. They show as one, each line once;
  // a Card the draft changes keeps its own panel and place.
  @Test fun aDraftsNewCardsShowAsOneAndAChangedCardAlone() {
    val d = KiffClient.json.decodeFromString<AgentDraft>(
      """{"id":"d","status":"draft","version":"v2","cards":[
          {"lines":["Read your emails"]},
          {"revises":"c1","current":{"lines":["Read Stripe payments"]},"lines":["Read and refund Stripe payments"]},
          {"lines":["Draft replies"]},
          {"lines":["Read your emails"]}]}""",
    )
    val shown = bot.tafs.app.views.draftCardsShown(d)
    assertEquals(2, shown.size)
    assertEquals(bot.tafs.app.views.DraftCardShown.New(listOf("Read your emails", "Draft replies")), shown[0])
    val changed = shown[1] as bot.tafs.app.views.DraftCardShown.One
    assertEquals("c1", changed.card.revises)
    assertEquals(listOf("Read and refund Stripe payments"), changed.lines)
    // A draft with no new Card shows each as it was.
    val revision = KiffClient.json.decodeFromString<AgentDraft>("""{"id":"d","status":"draft","version":"v3","cards":[{"revises":"c1","current":{"lines":["a"]},"lines":["b"]}]}""")
    assertTrue(bot.tafs.app.views.draftCardsShown(revision).single() is bot.tafs.app.views.DraftCardShown.One)
  }

  // A Card's total names no tool ("20 calls a day"): two new Cards with the same total each show it after their own tool, so the
  // second tool never reads as unlimited before the fingerprint. A Card exactly like an earlier one shows once.
  @Test fun aNewCardsTotalIsShownForEachCardThatHasIt() {
    val d = KiffClient.json.decodeFromString<AgentDraft>(
      """{"id":"d","status":"draft","version":"v1","cards":[
          {"lines":["Refund a payment","20 calls a day"]},
          {"lines":["Send an email","20 calls a day"]},
          {"lines":["Refund a payment","20 calls a day"]}]}""",
    )
    assertEquals(
      listOf(bot.tafs.app.views.DraftCardShown.New(listOf("Refund a payment", "20 calls a day", "Send an email", "20 calls a day"))),
      bot.tafs.app.views.draftCardsShown(d),
    )
    // Built from the grants too (no KIFF lines): the total follows each tool.
    val built = KiffClient.json.decodeFromString<AgentDraft>(
      """{"id":"d","status":"draft","version":"v1","cards":[
          {"grants":[{"action":"refund","title":"Refund a payment"}],"aggregates":[{"quantity":"count","limit":20,"window":"day"}]},
          {"grants":[{"action":"send_email","title":"Send an email"}],"aggregates":[{"quantity":"count","limit":20,"window":"day"}]}]}""",
    )
    val lines = (bot.tafs.app.views.draftCardsShown(built).single() as bot.tafs.app.views.DraftCardShown.New).lines
    assertEquals("each tool and its own total: $lines", 4, lines.size)
    assertEquals("the same total, once for each Card", lines[1], lines[3])
  }

  @Test fun twoGrantsThatReadAlikeEachAddTheirActionInWords() {
    val d = KiffClient.json.decodeFromString<AgentDraft>(
      """{"id":"d","status":"draft","version":"v1","cards":[
          {"grants":[{"action":"create_refund","title":"Write Stripe API data"}]},
          {"grants":[{"action":"update_customer","title":"Write Stripe API data"}]}]}""",
    )
    assertEquals(listOf(listOf("Write Stripe API data · create refund"), listOf("Write Stripe API data · update customer")), d.cardLines)
  }

  @Test fun aCardKiffKeepsAsItIsReadsAsUnchangedOnlyWhereKiffSaysSo() {
    val unchanged = KiffClient.json.decodeFromString<DraftCard>("""{"grants":[],"unchanged":true,"current":{"grants":[]}}""")
    assertTrue(unchanged.isUnchanged)
    assertFalse("a Card with nothing to compare isn't", KiffClient.json.decodeFromString<DraftCard>("""{"grants":[],"unchanged":true}""").isUnchanged)
    assertFalse(KiffClient.json.decodeFromString<DraftCard>("""{"grants":[],"current":{"grants":[]}}""").isUnchanged)
  }

  @Test fun aDraftsUnknownFieldsAreIgnoredAndAnUnreadCardIsNull() {
    val d = KiffClient.json.decodeFromString<AgentDraft>("""{"id":"d","status":"draft","version":"v1","brand_new":1,"retires":[{"id":"c9","current":{"grants":[{"action":"create_refund"}]}}]}""")
    assertNull(d.cards)
    assertEquals("create refund", d.retires!!.single().current!!.lines.single())
  }

  @Test fun theBylineSaysWhoMadeItInTafsCloudsWordsAndWhetherItBringsACard() {
    val made = Instant.parse("2026-10-27T09:00:00Z")
    fun line(json: String) = VersionWords.byline(KiffClient.json.decodeFromString<Version>(json))
    // One kiff/agents wrote itself has no by_words, and names no one.
    assertFalse(line("""{"n":1,"created":"$made"}""").contains("By"))
    assertTrue(line("""{"n":2,"by":"setup","by_words":"By Coach mode","created":"$made"}""").startsWith("By Coach mode · "))
    assertTrue(line("""{"n":2,"by":"u_2","by_words":"By someone on your account","created":"$made"}""").startsWith("By someone on your account · "))
    assertTrue(line("""{"n":2,"by_words":"By you","created":"$made","draft":"dr_1"}""").endsWith(" · brings a new Card"))
    assertFalse(line("""{"n":2,"by_words":"By you","created":"$made"}""").contains("brings a new Card"))
  }

  @Test fun anEndedTrialIsOneLine() {
    fun tried(why: String, calls: Int, held: Int, refused: Int) = VersionWords.tried(TrialSummary(t0, t0, why, calls, held, refused))
    assertTrue(tried("back", 3, 1, 0).endsWith(" · 3 calls, 1 held · went back"))
    assertTrue(tried("installed", 1, 0, 2).endsWith(" · 1 call, 2 refused · installed"))
    assertTrue(tried("idle", 0, 0, 0).endsWith(" · 0 calls · ended unused"))
    assertTrue(tried("replaced", 2, 0, 0).endsWith(" · ended"))
    assertTrue(tried("back", 3, 1, 0).startsWith("Tried "))
  }

  @Test fun theCardNoteSaysWhetherCardsAreRemoved() {
    assertTrue(VersionWords.cardNote(true).contains("removes the ones this version doesn't have"))
    assertFalse(VersionWords.cardNote(false).contains("removes"))
  }

  @Test fun aSwitchesDraftIsTheSwitchesOwnWhenItIsForThatVersion() {
    val s = bot.tafs.app.app.AppState(
      switches = mapOf("a" to bot.tafs.app.kiff.Switching(2, "redrafted", t0)),
    )
    val v = Version(2, null, null, t0, false, "original")
    assertEquals("redrafted", s.switchDraft(v, "a"))
    assertEquals("original", s.switchDraft(v, "b"))
    assertEquals("original", s.switchDraft(v.copy(n = 3), "a"))
    assertNull("a switch with no Card says none, whatever the version held", s.copy(switches = mapOf("a" to bot.tafs.app.kiff.Switching(2, null, t0))).switchDraft(v, "a"))
  }
}
