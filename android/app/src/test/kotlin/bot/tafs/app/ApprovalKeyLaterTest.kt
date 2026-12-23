@file:OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)

package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.app.CoachClaim
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.signing.DeviceSigner
import bot.tafs.app.signing.SignerException
import bot.tafs.app.signing.SigningKeys
import bot.tafs.app.signing.SoftwareKeys
import java.security.Signature
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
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
 * A session that signed in on a phone with no fingerprint holds no approval key in KIFF, and KIFF refuses what grants authority
 * (`approval_key_required`). A fingerprint added since gives the phone its key, and Check again, or the app back from the
 * phone's settings, registers it, with no new sign-in: KIFF takes a session's first approval key signed by its device key.
 * Only KIFF's refusal for good (another key held, or `view_only`) stops the phone asking.
 */
class ApprovalKeyLaterTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val register = "POST /v1/me/device/approval-key"
  private val inner = SoftwareKeys()
  private var enrolled = false

  /** The phone's keys: the approval key exists only once a fingerprint is enrolled, as the Keystore makes it. */
  private val keys = object : SigningKeys {
    override val publicKeyDER get() = inner.publicKeyDER
    override val approvalPublicKeyDER get() = if (enrolled) inner.approvalPublicKeyDER else ByteArray(0)
    override fun sign(message: ByteArray) = inner.sign(message)
    override fun approvalSignature(): Signature = if (enrolled) inner.approvalSignature() else throw SignerException(DeviceSigner.NO_FINGERPRINT)
  }
  private val signer = DeviceSigner(keys, auth)

  /** Signed in with no fingerprint, and KIFF has since said an act needs the approval key this session doesn't hold. */
  private suspend fun TestScope.signedInWithoutAKey(): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["holds.answer","cards.manage"]}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 403, """{"error":"approval_key_required"}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    secrets.save("at_1", AppModel.TOKEN); secrets.save("t_01", AppModel.TENANT); secrets.save("1", AppModel.KEYED)
    val m = testModel(auth = auth, transport = transport, secrets = secrets, signer = signer, start = false, scope = backgroundScope)
    m.restore()
    runCurrent()
    assertTrue("KIFF said the session holds no approval key", m.state.value.approvalKeyLost)
    assertTrue(m.state.value.noApprovalKeyHere)
    assertTrue("nothing to register without a fingerprint", transport.requestsTo(register).isEmpty())
    return m
  }

  @Test fun aFingerprintAddedSinceRegistersOnCheckAgainWithNoNewSignIn() = runTest {
    val m = signedInWithoutAKey()
    transport.answer(register, 200, """{"fingerprint":"${KiffClient.fingerprint(inner.approvalPublicKeyDER)}"}""")
    enrolled = true
    m.approvalsRechecked()
    runCurrent()
    val sent = transport.requestsTo(register).single()
    // Signed by the device key, with nothing asked: the person only added a fingerprint.
    assertTrue(sent.headers["KIFF-Device-Signature"].orEmpty().contains("v1="))
    assertTrue(auth.asked.isEmpty())
    assertEquals(KiffClient.fingerprint(inner.approvalPublicKeyDER), secrets.load(AppModel.APPROVAL_KEYED))
    assertFalse("this phone approves again", m.state.value.approvalKeyLost)
    assertFalse(m.state.value.noApprovalKeyHere)
  }

  @Test fun checkAgainWithNoFingerprintYetSendsNothing() = runTest {
    val m = signedInWithoutAKey()
    m.approvalsRechecked()
    runCurrent()
    assertTrue(transport.requestsTo(register).isEmpty())
    assertTrue(m.state.value.approvalKeyLost)
    assertTrue(m.state.value.noApprovalKeyHere)
  }

  @Test fun anotherKeyHeldStopsTheAsking() = runTest {
    val m = signedInWithoutAKey()
    transport.answer(register, 409, """{"error":"approval_key_set","fingerprint":"0000 1111 2222 3333"}""")
    enrolled = true
    m.approvalsRechecked()
    runCurrent()
    assertEquals(1, transport.requestsTo(register).size)
    assertTrue(m.state.value.approvalKeyLost)
    // KIFF's no is for good: Check again doesn't ask it again.
    m.approvalsRechecked()
    runCurrent()
    assertEquals(1, transport.requestsTo(register).size)
  }

  /** A refusal for good is the session's: signed in again, the phone registers its key. */
  @Test fun aRefusalForGoodEndsWithItsSession() = runTest {
    val m = signedInWithoutAKey()
    transport.answer(register, 409, """{"error":"approval_key_set","fingerprint":"0000 1111 2222 3333"}""")
    enrolled = true
    m.approvalsRechecked()
    runCurrent()
    assertEquals(1, transport.requestsTo(register).size)
    // A new sign-in: KIFF's new session holds no approval key, and takes this phone's.
    transport.answer("POST /v1/pair/claim", 200, """{"access_token":"at_2","expires_in":3600,"tenant":"t_01","subject":"user_1"}""")
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["holds.answer","cards.manage"]}""")
    transport.answer(register, 200, """{"fingerprint":"${KiffClient.fingerprint(inner.approvalPublicKeyDER)}"}""")
    m.finishPairSignIn(m.startPairSignIn(), "2026-11-14")
    runCurrent()
    assertEquals(2, transport.requestsTo(register).size)
    assertEquals(KiffClient.fingerprint(inner.approvalPublicKeyDER), secrets.load(AppModel.APPROVAL_KEYED))
    assertFalse(m.state.value.approvalKeyLost)
  }

  @Test fun aViewOnlySessionKiffRefusesStopsTheAsking() = runTest {
    val m = signedInWithoutAKey()
    transport.answer(register, 403, """{"error":"view_only"}""")
    enrolled = true
    m.approvalsRechecked()
    runCurrent()
    assertTrue(m.state.value.approvalViewOnly)
    m.approvalsRechecked()
    runCurrent()
    assertEquals(1, transport.requestsTo(register).size)
  }

  @Test fun aFailureTriesAgainOnTheNextCheck() = runTest {
    val m = signedInWithoutAKey()
    transport.answer(register, 503, """{"error":"unavailable"}""")
    transport.answer(register, 200, """{"fingerprint":"${KiffClient.fingerprint(inner.approvalPublicKeyDER)}"}""")
    enrolled = true
    m.approvalsRechecked()
    runCurrent()
    assertTrue(m.state.value.approvalKeyLost)
    m.approvalsRechecked()
    runCurrent()
    assertEquals(2, transport.requestsTo(register).size)
    assertFalse(m.state.value.approvalKeyLost)
  }

  /** tafs cloud's talks-first start, as `coachTalksFirst()` serves it. */
  private val talksFirstSetup =
    """{"setup":null,"start":{"state":"to_give","scheme":"kiff.request.v1","agent_id":"setup","talks_first":true,"requests":[{"id":"draft","method":"POST","path":"/v1/me/agent-drafts","body":{"agent_id":"setup","label":"Coach","no_tools":true}}]}}"""

  /**
   * A phone with no fingerprint is offered Coach's talks-first start too (docs/coach.md, "A device that approves nothing starts
   * Coach too"): talking to Coach is no act, and KIFF takes that session's first no_tools draft, answering it with the claim
   * sealed to tafs cloud (kiff/cloud#527). A fingerprint added since, its key registered on Check again, keeps it offered.
   */
  @Test fun noFingerprintIsOfferedTalksFirstAndStillIsOnceAKeyIsRegistered() = runTest {
    val m = signedInWithoutAKey()
    transport.answer("GET /v1/setup", 200, talksFirstSetup)
    m.loadCoach()
    assertTrue("a phone with no fingerprint talks to Coach first", m.coachTalksFirst.value)
    transport.answer(register, 200, """{"fingerprint":"${KiffClient.fingerprint(inner.approvalPublicKeyDER)}"}""")
    enrolled = true
    m.approvalsRechecked()
    runCurrent()
    assertTrue(m.coachTalksFirst.value)
  }

  /**
   * Its first Send starts Coach with nothing asked: Coach's no_tools draft signed by the device key, and KIFF's sealed claim handed
   * to tafs cloud as it came. The phone never sends a claim secret it doesn't hold, and never opens the seal.
   */
  @Test fun aPhoneWithNoFingerprintStartsCoachWithTheClaimSealedToTafsCloud() = runTest {
    val m = signedInWithoutAKey()
    transport.answer("GET /v1/setup", 200, talksFirstSetup)
    m.loadCoach()
    transport.answer("GET /v1/setup", 200, """{"setup":null}""")
    transport.answer("POST /v1/me/agent-drafts", 200, """{"id":"dr_setup","status":"confirmed","sealed_claim":"k1.c2VhbGVk"}""")
    transport.answer("GET /v1/me/devices", 200, """{"devices":[{"id":"dev_1","name":"tafs on Android phone","this_device":true}]}""")
    transport.answer("POST /v1/accounts/t_01/enrolment", 200, """{"tenant":"t_01","device":"ab12","kept":true}""")
    transport.answer("POST /v1/setup", 200, """{"setup":{"id":"setup_1","name":"Coach","kiff_agent":"setup-acme"}}""")
    transport.answer("GET /v1/setup", 200, """{"setup":{"id":"setup_1","name":"Coach","kiff_agent":"setup-acme"},"tools":{"state":"given"}}""")
    val started = m.startCoach()
    assertTrue("${m.state.value.coachStartError} after ${transport.requests.map { it.method + " " + it.url.substringAfter("//").substringAfter("/") }}", started)
    assertEquals("nothing asked", emptyList<String>(), auth.fingerprints)
    val draft = KiffClient.json.parseToJsonElement(String(transport.requestsTo("POST /v1/me/agent-drafts").single().body!!)).jsonObject
    assertEquals("true", draft.getValue("no_tools").jsonPrimitive.content)
    assertNotNull(transport.requestsTo("POST /v1/me/agent-drafts").single().headers["KIFF-Device-Signature"])
    val setup = KiffClient.json.parseToJsonElement(String(transport.requestsTo("POST /v1/setup").single().body!!)).jsonObject
    assertEquals("k1.c2VhbGVk", setup.getValue("sealed_claim").jsonPrimitive.content)
    assertNull("no claim secret beside it", setup["claim_secret"])
    assertEquals("dr_setup", setup.getValue("draft_id").jsonPrimitive.content)
    assertTrue("no approval key asked for on a phone that has none", transport.requestsTo(register).isEmpty())
  }

  /** KIFF's answer to Coach's first draft carries exactly one claim; both, or neither, claims nothing. */
  @Test fun coachsFirstDraftIsClaimedByExactlyOneOfTheTwo() = runTest {
    val m = signedInWithoutAKey()
    fun draft(json: String) = KiffClient.json.decodeFromString<bot.tafs.app.kiff.AgentDraft>(json)
    assertEquals(CoachClaim.Secret("cs_1"), m.coachClaim(draft("""{"id":"d","claim_secret":"cs_1"}""")))
    assertEquals(CoachClaim.Sealed("k1.x"), m.coachClaim(draft("""{"id":"d","sealed_claim":"k1.x"}""")))
    assertNull("both", m.coachClaim(draft("""{"id":"d","claim_secret":"cs_1","sealed_claim":"k1.x"}""")))
    assertNull("neither", m.coachClaim(draft("""{"id":"d"}""")))
    assertNull("blank", m.coachClaim(draft("""{"id":"d","sealed_claim":"  "}""")))
  }

  @Test fun aViewOnlySessionKiffRefusesIsNeverOfferedTalksFirst() = runTest {
    val m = signedInWithoutAKey()
    transport.answer("GET /v1/setup", 200, talksFirstSetup)
    m.loadCoach()
    transport.answer(register, 403, """{"error":"view_only"}""")
    enrolled = true
    m.approvalsRechecked()
    runCurrent()
    assertTrue(m.state.value.approvalViewOnly)
    assertFalse(m.coachTalksFirst.value)
  }
}
