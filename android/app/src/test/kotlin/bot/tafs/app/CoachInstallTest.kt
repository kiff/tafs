package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.CardException
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.KiffMapping
import bot.tafs.app.model.Answer
import bot.tafs.app.model.VersionInstall
import java.net.URI
import java.time.Instant
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Coach's held version_install (kiff/tafs#206): approving it is installing the version, then Coach hears. Fakes stand in for KIFF and tafs cloud. */
class CoachInstallTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val t0 = Instant.parse("2026-10-28T09:00:00Z")

  private val coach = "setup-acme"
  private fun installHeld(subject: String = coach, args: String = """{"taf":"taf_1","n":2}""") =
    """{"id":"ce_7","subject":"$subject","action":"version_install","title":"Install a version","entity_id":"tc-7","proposal_id":"prop_7","accounting_version":1,
       "reason_text":"Installing a version asks you each time","breaches":[{"outcome":"limit_reached","reason":"every install waits for you"}],"arguments":$args,
       "created_at":"2026-10-28T09:00:00Z","expires_at":"2099-01-01T00:00:00Z"}"""

  private val home = """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}"""

  private val versions = "GET /v1/tafs/taf_1/versions"
  private val switch2 = "POST /v1/tafs/taf_1/versions/2/switch"
  private val live2 = "POST /v1/tafs/taf_1/versions/2/live"
  private val cancel = "DELETE /v1/tafs/taf_1/switching"
  private val approve = "POST /v1/me/card-exceptions/ce_7/approve-once"

  private fun state(v2Live: Boolean, v2Draft: Boolean) =
    """{"versions":[{"n":1,"created":"2026-10-20T09:00:00Z","live":${!v2Live}},{"n":2,"note":"Asks before refunds over 50","by":"setup","created":"2026-10-27T09:00:00Z","live":$v2Live${if (v2Draft) ""","draft":"dr_1"""" else ""}}],"switching":null}"""

  private fun reads(held: String = installHeld(), coachNamed: Boolean = true, tools: String = """{"state":"given"}""") {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["holds.answer","cards.manage","members.manage"]}""")
    transport.answer("GET /v1/home", 200, home)
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[$held]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{"refunds-1":{"use":true,"oversee":true,"manage":true}}}""")
    transport.answer("GET /v1/setup", 200, if (coachNamed) """{"setup":{"id":"setup_1","name":"Coach","kiff_agent":"$coach"},"tools":$tools}""" else """{"setup":null}""")
  }

  private suspend fun model(): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    return testModel(auth = auth, transport = transport, secrets = secrets, signer = signer, clock = { t0 }, start = false).also { it.restore(); it.refresh() }
  }

  private fun order() = transport.requests.map { it.method + " " + URI(it.url).path }

  // MARK: Which held call is an install

  private fun exception(json: String) = KiffClient.json.decodeFromString<CardException>(json)

  @Test fun anInstallIsSaidAsOneWithNoArgumentsAndNoRuleBadge() {
    val call = KiffMapping.held(exception(installHeld()), coach)
    assertEquals("KIFF's own title", "Install a version", call.proposed.summary)
    assertTrue("no n: or taf: under Details", call.details.isNullOrEmpty())
    assertEquals("no badge: installing is asked every time, never outside the Card", "", call.reason)
    // Another agent's call of the same name stays an ordinary held call.
    val other = KiffMapping.held(exception(installHeld(subject = "refunds-1")), coach)
    assertTrue(other.reason.isNotEmpty())
    assertFalse(other.details.isNullOrEmpty())
  }

  @Test fun onlyCoachsOwnHeldVersionInstallIsAnInstall() {
    assertEquals(VersionInstall("taf_1", 2), KiffMapping.install(exception(installHeld()), coach))
    assertNull("another agent's call of the same name", KiffMapping.install(exception(installHeld(subject = "refunds-1")), coach))
    assertNull("no Coach named by tafs cloud", KiffMapping.install(exception(installHeld()), null))
    assertNull("no version", KiffMapping.install(exception(installHeld(args = """{"taf":"taf_1"}""")), coach))
    assertNull("no taf", KiffMapping.install(exception(installHeld(args = """{"n":2}""")), coach))
    assertEquals(VersionInstall("Refunds", 3), KiffMapping.install(exception(installHeld(args = """{"taf":"Refunds","n":"3"}""")), coach))
  }

  @Test fun coachsInstallWhoseVersionDoesntReadIsRefuseOnlyNeverAnOrdinaryCall() {
    for (args in listOf("""{"taf":"taf_1"}""", """{"n":2}""", """{"taf":"taf_1","n":0}""", """{"taf":"taf_1","n":2.5}""", """{"taf":"","n":2}""")) {
      val call = KiffMapping.held(exception(installHeld(args = args)), coach)
      assertNull(args, call.install)
      assertTrue("$args: read as unreadable", call.unreadable)
      assertFalse("$args: no Approve once", call.approvableOnce)
    }
    // A readable one is the install, answered by installing it.
    val readable = KiffMapping.held(exception(installHeld()), coach)
    assertFalse(readable.unreadable)
    // Keyed on the action: another agent's version_install, or Coach's before its agent is known, is Refuse only too.
    assertTrue(KiffMapping.held(exception(installHeld(subject = "refunds-1")), coach).unreadable)
    assertTrue(KiffMapping.held(exception(installHeld()), null).unreadable)
  }

  @Test fun theListReadsCoachsAgentToKnowItsInstall() = runTest {
    reads()
    val m = model()
    assertEquals(VersionInstall("taf_1", 2), m.state.value.held.single().install)
  }

  @Test fun withNoCoachFromTafsCloudItAsksAsAnyHeldCall() = runTest {
    reads(coachNamed = false)
    val m = model()
    assertNull(m.state.value.held.single().install)
  }

  // MARK: Installing

  @Test fun approvingAnInstallAloneIsRefusedSoCoachNeverHearsOfAHalfDoneOne() = runTest {
    reads()
    val m = model()
    assertEquals(false, m.answer(m.state.value.held.single(), Answer.ApproveOnce))
    assertEquals("Install it from its card: the version goes live, then Coach hears.", m.state.value.lastError)
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertTrue(auth.asked.isEmpty())
  }

  @Test fun anInstallWithNoCardSignsCoachsApprovalThenTheLiveRequestThenSendsTheApproval() = runTest {
    reads()
    transport.answer(versions, 200, state(v2Live = false, v2Draft = false))
    transport.answer(switch2, 200, """{"switching":{"n":2,"draft":null,"at":"2026-10-28T09:00:00Z"}}""")
    transport.answer(live2, 200)
    transport.answer(approve, 200)
    val m = model()
    val call = m.state.value.held.single()
    val ready = m.beginCoachInstall(call)
    assertNotNull(ready)
    assertEquals(false, ready!!.hasCard)
    assertEquals("refunds-1", ready.tafId)
    // What's in the way is stopped first.
    assertEquals("true", KiffClient.json.parseToJsonElement(String(transport.requestsTo(switch2).first().body!!)).jsonObject.getValue("stop_blocking").jsonPrimitive.content)
    assertTrue(m.useVersion(ready.version, ready.tafId, null, approving = call))
    // Two fingerprints, one message each: Coach's held call approved, then the request that makes version 2 live, signed as
    // every install with no Card draft is (tafs cloud refuses an unsigned one once TAFS_SIGNED_VERSION is on).
    assertEquals(listOf("Use version 2 of Refunds, as Coach asked", "Use version 2 of Refunds"), auth.asked)
    assertEquals(auth.asked, auth.fingerprints)
    assertNotNull("live signed", transport.requestsTo(live2).single().headers["KIFF-Device-Signature"])
    val o = order()
    assertTrue("live before Coach hears", o.indexOf(live2) < o.indexOf(approve))
    val sent = KiffClient.json.parseToJsonElement(String(transport.requestsTo(approve).single().body!!)).jsonObject
    assertNotNull("signed", sent["signature"])
  }

  private val confirm = "POST /v1/me/agent-drafts/dr_1/confirm"

  /** Coach's install of version 2 with its Card, up to the confirm, which KIFF answers with [confirmed]. */
  private suspend fun installWithCard(confirmed: String, tools: String = """{"state":"given"}"""): Boolean {
    reads(tools = tools)
    transport.answer(versions, 200, state(v2Live = false, v2Draft = true))
    transport.answer(switch2, 200, """{"switching":{"n":2,"draft":"dr_1","at":"2026-10-28T09:00:00Z"}}""")
    transport.answer("GET /v1/me/agent-drafts/dr_1", 200, """{"id":"dr_1","agent_id":"refunds-1","status":"draft","version":"v3","cards":[]}""")
    transport.answer(confirm, 200, confirmed)
    transport.answer(live2, 200)
    transport.answer(approve, 200)
    val m = model()
    // Coach's tools as tafs cloud says them, read as Coach's screen does.
    if (tools != """{"state":"given"}""") {
      transport.answer("GET /v1/tafs/setup_1/conversation", 200, """{"messages":[]}""")
      m.loadCoach()
      assertTrue(m.state.value.coachTools?.toGive == true)
    }
    val call = m.state.value.held.single()
    val ready = m.beginCoachInstall(call)!!
    assertTrue(ready.hasCard)
    val done = m.useVersion(ready.version, ready.tafId, "v3", approving = call)
    // The confirm names Coach's held call, at the version shown, so KIFF can approve it under the same signature.
    val hold = KiffClient.json.parseToJsonElement(String(transport.requestsTo(confirm).single().body!!)).jsonObject.getValue("hold").jsonObject
    assertEquals("ce_7", hold.getValue("id").jsonPrimitive.content)
    assertEquals("1", hold.getValue("accounting_version").jsonPrimitive.content)
    val o = order()
    assertTrue(o.indexOf(confirm) < o.indexOf(live2))
    // The new Card is read again once live, so the taf's page shows its limits, not the old ones.
    assertTrue(o.lastIndexOf("GET /v1/home") > o.indexOf(live2))
    return done
  }

  @Test fun coachsToolsStillToGiveAreAskedInTheirOwnStepNeverGivenInsideTheInstall() = runTest {
    val toGive = """{"state":"to_give","connect":{"body":{"connections":[]},"lines":["Read your tafs"]}}"""
    assertTrue(installWithCard("""{"id":"dr_1","status":"confirmed","version":"v3","hold":{"id":"ce_7","status":"approved"}}""", tools = toGive))
    // The install's one fingerprint, and nothing of Coach's tools sent under it.
    assertEquals(listOf("Use version 2 of Refunds, with its Card, as Coach asked"), auth.asked)
    assertTrue(transport.requestsTo("POST /v1/connections/batch").isEmpty())
  }

  @Test fun anInstallWithACardWhoseConfirmKiffTakesForCoachsCallAsksOnceAndSendsNoOtherAnswer() = runTest {
    assertTrue(installWithCard("""{"id":"dr_1","status":"confirmed","version":"v3","hold":{"id":"ce_7","status":"approved"}}"""))
    assertEquals(listOf("Use version 2 of Refunds, with its Card, as Coach asked"), auth.fingerprints)
    assertEquals(auth.fingerprints, auth.asked)
    assertTrue(transport.requestsTo(approve).isEmpty())
  }

  @Test fun aKiffThatDoesntTakeCoachsCallWithTheConfirmGetsItsOwnApprovalOnceLive() = runTest {
    // A KIFF from before, which ignores the hold: the draft alone.
    assertTrue(installWithCard("""{"id":"dr_1","status":"confirmed","version":"v3"}"""))
    assertEquals(listOf("Use version 2 of Refunds, with its Card, as Coach asked", "Answer Install a version"), auth.fingerprints)
    assertEquals(auth.fingerprints, auth.asked)
    val o = order()
    assertTrue(o.indexOf(live2) < o.indexOf(approve))
  }

  @Test fun aHoldKiffDidntApproveWithTheConfirmIsAnsweredAsAnyOther() = runTest {
    // Signed in a window with the device key, say: a held answer takes the approval key.
    assertTrue(installWithCard("""{"id":"dr_1","status":"confirmed","version":"v3","hold":{"id":"ce_7","status":"approval_key_required","detail":"…"}}"""))
    assertEquals(1, transport.requestsTo(approve).size)
    assertEquals("Answer Install a version", auth.fingerprints.last())
  }

  @Test fun anotherHoldsApprovalInTheAnswerDoesntCountForThisOne() = runTest {
    assertTrue(installWithCard("""{"id":"dr_1","status":"confirmed","version":"v3","hold":{"id":"ce_8","status":"approved"}}"""))
    assertEquals(1, transport.requestsTo(approve).size)
  }

  @Test fun aVersionLiveAlreadyIsOnlyToldToCoach() = runTest {
    reads()
    transport.answer(versions, 200, state(v2Live = true, v2Draft = false))
    transport.answer(approve, 200)
    val m = model()
    assertNull(m.beginCoachInstall(m.state.value.held.single()))
    assertTrue(transport.requestsTo(switch2).isEmpty())
    assertEquals(1, transport.requestsTo(approve).size)
    assertEquals(1, auth.asked.size)
  }

  @Test fun anOwnerWhoBacksOutLeavesTheLiveVersionAndCoachUnanswered() = runTest {
    reads()
    transport.answer(versions, 200, state(v2Live = false, v2Draft = false))
    transport.answer(switch2, 200, """{"switching":{"n":2,"draft":null,"at":"2026-10-28T09:00:00Z"}}""")
    transport.answer(cancel, 200, """{"cancelled":true}""")
    val m = model()
    val call = m.state.value.held.single()
    val ready = m.beginCoachInstall(call)!!
    auth.confirms = false
    assertEquals(false, m.useVersion(ready.version, ready.tafId, null, approving = call))
    assertEquals(1, transport.requestsTo(cancel).size)
    assertTrue(transport.requestsTo(live2).isEmpty())
    assertTrue(transport.requestsTo(approve).isEmpty())
  }

  @Test fun anOwnerWhoBacksOutOfTheSecondPromptLeavesTheLiveVersionAndCoachUnanswered() = runTest {
    reads()
    transport.answer(versions, 200, state(v2Live = false, v2Draft = false))
    transport.answer(switch2, 200, """{"switching":{"n":2,"draft":null,"at":"2026-10-28T09:00:00Z"}}""")
    transport.answer(cancel, 200, """{"cancelled":true}""")
    val m = model()
    val call = m.state.value.held.single()
    val ready = m.beginCoachInstall(call)!!
    // Coach's approval is given, the live request is backed out of.
    auth.whilePrompted = { if (auth.asked.size == 2) auth.confirms = false }
    assertEquals(false, m.useVersion(ready.version, ready.tafId, null, approving = call))
    assertEquals(2, auth.asked.size)
    assertEquals(1, transport.requestsTo(cancel).size)
    assertTrue(transport.requestsTo(live2).isEmpty())
    assertTrue("Coach's approval, signed, is never sent", transport.requestsTo(approve).isEmpty())
  }

  @Test fun aTafThatIsNotHereOrAVersionItLacksSaysSo() = runTest {
    reads(held = installHeld(args = """{"taf":"Payouts","n":2}"""))
    val m = model()
    assertNull(m.beginCoachInstall(m.state.value.held.single()))
    assertEquals("Coach asked to install a version of a taf that isn't here.", m.state.value.lastError)
  }

  // MARK: Installed from elsewhere

  /**
   * Version 2 installed from the dial's card or Versions, which names no held call, with Coach's [held] install in Needs you:
   * with its Card ([draft]) the confirm KIFF answers with [confirmed]. [answeredAtKiff]: KIFF's list reads empty from then on.
   */
  private suspend fun installFromDial(confirmed: String, held: String = installHeld(), draft: Boolean = true, answeredAtKiff: Boolean = false): Pair<AppModel, Boolean> {
    reads(held = held)
    transport.answer(versions, 200, state(v2Live = false, v2Draft = draft))
    transport.answer(switch2, 200, """{"switching":{"n":2,"draft":${if (draft) "\"dr_1\"" else "null"},"at":"2026-10-28T09:00:00Z"}}""")
    transport.answer("GET /v1/me/agent-drafts/dr_1", 200, """{"id":"dr_1","agent_id":"refunds-1","status":"draft","version":"v3","cards":[]}""")
    transport.answer(confirm, 200, confirmed)
    transport.answer(live2, 200)
    transport.answer(approve, 200)
    val m = model()
    if (answeredAtKiff) transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    m.loadVersions("refunds-1")
    val v2 = m.state.value.versions.getValue("refunds-1").first { it.n == 2 }
    return m to m.useVersion(v2, "refunds-1", if (draft) "v3" else null)
  }

  private fun confirmHold() = KiffClient.json.parseToJsonElement(String(transport.requestsTo(confirm).single().body!!)).jsonObject["hold"]

  /** The install from the dial answers Coach's held install, so it leaves Needs you and nothing asks again once v2 is live. */
  @Test fun installingTheVersionFromTheDialAnswersCoachsHeldInstallUnderTheOneFingerprintAndNothingAsksAgain() = runTest {
    val (m, done) = installFromDial("""{"id":"dr_1","status":"confirmed","version":"v3","hold":{"id":"ce_7","status":"approved"}}""", answeredAtKiff = true)
    assertTrue(done)
    // The confirm names Coach's held call, so KIFF approves it with the Card.
    assertEquals("ce_7", confirmHold()!!.jsonObject.getValue("id").jsonPrimitive.content)
    assertEquals(listOf("Use version 2 of Refunds, with its Card, as Coach asked"), auth.asked)
    assertTrue("approved with the confirm: no answer of its own", transport.requestsTo(approve).isEmpty())
    assertTrue("Needs you lets it go", m.state.value.held.none { it.install != null })
  }

  @Test fun aKiffThatDoesntTakeItWithTheConfirmGetsItsOwnApprovalOnceLive() = runTest {
    val (_, done) = installFromDial("""{"id":"dr_1","status":"confirmed","version":"v3"}""")
    assertTrue(done)
    assertEquals(listOf("Use version 2 of Refunds, with its Card, as Coach asked", "Answer Install a version"), auth.asked)
    val o = order()
    assertTrue("live before Coach hears", o.indexOf(live2) < o.indexOf(approve))
    // Answered at KIFF, so Coach doesn't ask again.
    assertEquals(1, transport.requestsTo(approve).size)
  }

  /** Coach's held install naming [args] isn't this install's: the confirm names no hold, and it stays in Needs you. */
  private suspend fun notThisOne(args: String) {
    val (m, done) = installFromDial("""{"id":"dr_1","status":"confirmed","version":"v3"}""", held = installHeld(args = args))
    assertTrue(done)
    assertNull(confirmHold())
    assertEquals(listOf("Use version 2 of Refunds, with its Card"), auth.asked)
    assertEquals(1, m.state.value.held.size)
  }

  @Test fun aHeldInstallOfAnotherVersionIsNotTouched() = runTest { notThisOne("""{"taf":"taf_1","n":3}""") }

  @Test fun aHeldInstallOfAnotherTafIsNotTouched() = runTest { notThisOne("""{"taf":"taf_9","n":2}""") }

  /** Matched on KIFF's record of the taf (tafs cloud's id), never on a name in its words. */
  @Test fun aHeldInstallNamingTheTafByNameIsNotTouched() = runTest { notThisOne("""{"taf":"Refunds","n":2}""") }

  @Test fun aHeldInstallReadOnlyInPartStaysInNeedsYou() = runTest {
    val partly = installHeld().removeSuffix("}") + ""","arguments_unavailable":true}"""
    val (m, done) = installFromDial("""{"id":"dr_1","status":"confirmed","version":"v3"}""", held = partly)
    assertTrue(done)
    assertNull(confirmHold())
    assertTrue(m.state.value.held.single().unreadable)
  }

  /** With no Card: the install as ever, then Coach's held install approved behind its own fingerprint, so nothing asks again. */
  @Test fun withNoCardTheHeldInstallIsApprovedOnceLiveWithItsOwnFingerprint() = runTest {
    val (_, done) = installFromDial("{}", draft = false)
    assertTrue(done)
    assertEquals(listOf("Use version 2 of Refunds", "Answer Install a version"), auth.asked)
    assertEquals(auth.asked, auth.fingerprints)
    val o = order()
    assertTrue("live before Coach hears", o.indexOf(live2) < o.indexOf(approve))
    // Answered at KIFF, signed, so Coach doesn't ask again.
    assertNotNull("signed", KiffClient.json.parseToJsonElement(String(transport.requestsTo(approve).single().body!!)).jsonObject["signature"])
  }

  @Test fun backingOutOfTheAnswerKeepsTheLiveVersionAndTheHeldInstall() = runTest {
    auth.whilePrompted = { if (auth.asked.size == 2) auth.confirms = false }
    val (m, done) = installFromDial("{}", draft = false)
    assertTrue("v2 is live", done)
    assertEquals(1, transport.requestsTo(live2).size)
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertEquals(1, m.state.value.held.count { it.install != null })
  }
}
