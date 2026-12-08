@file:OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)

package bot.tafs.app

import bot.tafs.app.app.AppModel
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
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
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
    transport.answer("POST /v1/auth/device/token", 200, """{"access_token":"at_2","expires_in":3600,"tenant":"t_01","subject":"user_1"}""")
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["holds.answer","cards.manage"]}""")
    transport.answer(register, 200, """{"fingerprint":"${KiffClient.fingerprint(inner.approvalPublicKeyDER)}"}""")
    m.finishSignIn(bot.tafs.app.kiff.DeviceStart("dc_1", "ABCD-1234", "https://app.kiff.dev/device", "https://app.kiff.dev/device?c=ABCD-1234", expiresIn = 600, interval = 5))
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
   * Coach talks first only on a session KIFF takes the draft from: a phone with no fingerprint signs in view-only, and KIFF refuses
   * `POST /v1/me/agent-drafts` from it, `no_tools` included. So it keeps the wall, and is offered talks-first once a fingerprint
   * is added and its key registered on Check again, with no new sign-in.
   */
  @Test fun noFingerprintMeansNoTalksFirstUntilAKeyIsRegistered() = runTest {
    val m = signedInWithoutAKey()
    transport.answer("GET /v1/setup", 200, talksFirstSetup)
    m.loadCoach()
    assertFalse("a view-only session isn't offered the free start", m.coachTalksFirst.value)
    // A fingerprint added since, its key registered on Check again: the start already served is offered now.
    transport.answer(register, 200, """{"fingerprint":"${KiffClient.fingerprint(inner.approvalPublicKeyDER)}"}""")
    enrolled = true
    m.approvalsRechecked()
    runCurrent()
    assertTrue(m.coachTalksFirst.value)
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
