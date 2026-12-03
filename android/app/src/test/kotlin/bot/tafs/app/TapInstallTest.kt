package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.app.TapInstallAsk
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.Version
import bot.tafs.app.kiff.VersionChange
import bot.tafs.app.model.Words
import java.security.KeyFactory
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.time.Instant
import java.util.Base64
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.yield
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A version a plain tap installs (docs/api.md, the switch's `change`): tafs cloud says `confirm: tap` for a change that widens
 * nothing, and the app asks Install or Cancel with no fingerprint, as iOS does. tafs cloud works it out again at `…/live`; when it
 * now asks for a signature (403 `signature_required`), the fingerprint is asked once and the install sent once more, signed, and
 * never again unsigned. A fake tafs cloud stands in: no real version is installed.
 */
class TapInstallTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val t0 = Instant.parse("2026-10-28T09:00:00Z")

  private val versions = "GET /v1/tafs/taf_1/versions"
  private val switch2 = "POST /v1/tafs/taf_1/versions/2/switch"
  private val live2 = "POST /v1/tafs/taf_1/versions/2/live"
  private val cancel = "DELETE /v1/tafs/taf_1/switching"

  private val v2 = Version(2, "Shorter replies", null, t0, false)

  private fun reads(me: String = """{"tenant_id":"t_01","tenant_slug":"acme","tenant_display_name":"Acme Pay"}""") {
    transport.answer("GET /v1/me", 200, me)
    transport.answer(
      "GET /v1/home", 200,
      """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""",
    )
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{"refunds-1":{"use":true,"oversee":true,"manage":true}}}""")
    transport.answer(versions, 200, """{"versions":[{"n":1,"created":"2026-10-20T09:00:00Z","live":false},{"n":2,"created":"2026-10-27T09:00:00Z","live":true}],"switching":null}""")
    transport.answer(cancel, 200, """{"cancelled":true}""")
  }

  /** The switch's answer, with tafs cloud's `change` as given (raw JSON), or none. */
  private fun switching(change: String?) =
    """{"switching":{"n":2,"draft":null,"at":"2026-10-28T09:00:00Z"}${change?.let { ""","change":$it""" } ?: ""}}"""

  private fun change(kind: String = "words", confirm: String = "tap") = """{"kind":"$kind","changed":["instructions"],"confirm":"$confirm"}"""

  private suspend fun model(): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    return testModel(auth = auth, transport = transport, secrets = secrets, signer = signer, clock = { t0 }, start = false).also { it.restore() }
  }

  /** The tap install on screen, once the switch has answered. */
  private suspend fun asked(m: AppModel): TapInstallAsk {
    repeat(2_000) {
      m.tapInstall.value?.let { return it }
      yield()
      Thread.sleep(1)
    }
    throw AssertionError("no tap install was asked")
  }

  private fun signature(i: Int) = transport.requestsTo(live2)[i].headers["KIFF-Device-Signature"]

  private fun verifies(i: Int): Boolean {
    val request = transport.requestsTo(live2)[i]
    val parts = request.headers.getValue("KIFF-Device-Signature").split(",")
    val message = KiffClient.requestMessage("t_01", "POST", "/v1/tafs/taf_1/versions/2/live", request.body!!, parts[0].removePrefix("t="))
    val key = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(signer.approvalPublicKeyDER))
    return Signature.getInstance("SHA256withECDSA").run {
      initVerify(key)
      update(message)
      verify(Base64.getDecoder().decode(parts[1].removePrefix("v1=")))
    }
  }

  @Test fun aChangeTafsCloudSaysATapInstallsIsAskedWithInstallAndNoFingerprint() = runTest {
    reads()
    transport.answer(switch2, 200, switching(change()))
    transport.answer(live2, 200, """{"live":2}""")
    val m = model()
    val use = async(start = CoroutineStart.UNDISPATCHED) { m.useVersion(v2, "refunds-1") }
    val ask = asked(m)
    assertEquals(2, ask.n)
    assertEquals(Words.Version.tapWords, ask.line)
    assertTrue("the version's own note goes with it", ask.message.contains("Shorter replies"))
    assertTrue("nothing sent before Install", transport.requestsTo(live2).isEmpty())
    m.answerTapInstall(true)
    assertTrue(use.await())
    assertTrue("no fingerprint for a tap", auth.asked.isEmpty())
    assertEquals(1, transport.requestsTo(live2).size)
    assertNull("the install goes unsigned, as tafs cloud allows it", signature(0))
    assertNull(m.tapInstall.value)
    assertNull(m.state.value.versionErrors["refunds-1"])
  }

  @Test fun aNarrowedCardSaysItAllowsNothingNew() = runTest {
    reads()
    transport.answer(switch2, 200, switching(change(kind = "narrow")))
    transport.answer(live2, 200, """{"live":2}""")
    val m = model()
    val use = async(start = CoroutineStart.UNDISPATCHED) { m.useVersion(v2, "refunds-1") }
    assertEquals(Words.Version.tapNarrow, asked(m).line)
    m.answerTapInstall(true)
    assertTrue(use.await())
    assertTrue(auth.asked.isEmpty())
  }

  @Test fun cancelOnTheTapDropsTheSwitchAndSendsNothing() = runTest {
    reads()
    transport.answer(switch2, 200, switching(change()))
    val m = model()
    val use = async(start = CoroutineStart.UNDISPATCHED) { m.useVersion(v2, "refunds-1") }
    asked(m)
    m.answerTapInstall(false)
    assertFalse(use.await())
    assertTrue("never made live", transport.requestsTo(live2).isEmpty())
    assertEquals("the switch is dropped, so the taf runs again", 1, transport.requestsTo(cancel).size)
    assertTrue(auth.asked.isEmpty())
    assertNull(m.tapInstall.value)
  }

  /**
   * A session KIFF keeps view-only (`approval_mode: view`) changes nothing: no version goes live from it, on a tap or signed, no
   * switch begins (it would stop the taf), and no trial is installed. KIFF's view-only line says so, and nothing is sent.
   */
  @Test fun aViewOnlySessionInstallsNothingAndSaysWhy() = runTest {
    reads(me = """{"tenant_id":"t_01","tenant_slug":"acme","approval_mode":"view"}""")
    transport.answer(switch2, 200, switching(change()))
    transport.answer(live2, 200, """{"live":2}""")
    val m = model()
    assertTrue(m.state.value.approvalViewOnly)
    assertFalse(m.useVersion(v2, "refunds-1"))
    assertNull("no tap offered", m.tapInstall.value)
    assertEquals(Words.Approval.viewOnly, m.state.value.versionErrors["refunds-1"])
    assertNull("no switch begins", m.prepareSwitch(v2, "refunds-1"))
    assertTrue("no switch begun", transport.requestsTo(switch2).isEmpty())
    assertTrue("nothing goes live", transport.requestsTo(live2).isEmpty())
    assertTrue(auth.asked.isEmpty())
  }

  /** Signed out while the tap waits: it's answered Cancel, the dialog goes, and nothing is sent for the account that left. */
  @Test fun signingOutAnswersAnOpenTapWithCancel() = runTest {
    reads()
    transport.answer(switch2, 200, switching(change()))
    val m = model()
    val use = async(start = CoroutineStart.UNDISPATCHED) { m.useVersion(v2, "refunds-1") }
    asked(m)
    m.signOut(tellKiff = false)
    assertFalse(use.await())
    assertNull(m.tapInstall.value)
    assertTrue(transport.requestsTo(live2).isEmpty())
    assertTrue(auth.asked.isEmpty())
  }

  /** Condition 2: the change moved between the switch and the install, and tafs cloud now asks for the signature. */
  @Test fun aTapTafsCloudNowRefusesUnsignedIsSignedOnceAndSentOnceMore() = runTest {
    reads()
    transport.answer(switch2, 200, switching(change()))
    transport.answer(live2, 403, """{"error":"Install it from your device.","code":"signature_required"}""")
    transport.answer(live2, 200, """{"live":2}""")
    val m = model()
    val use = async(start = CoroutineStart.UNDISPATCHED) { m.useVersion(v2, "refunds-1") }
    asked(m)
    m.answerTapInstall(true)
    assertTrue(use.await())
    assertEquals("one fingerprint, for the signed install", listOf("Use version 2 of Refunds"), auth.asked)
    assertEquals(2, transport.requestsTo(live2).size)
    assertNull(signature(0))
    assertNotNull(signature(1))
    assertTrue("the approval key signs the second install", verifies(1))
    assertNull(m.state.value.versionErrors["refunds-1"])
  }

  @Test fun backingOutOfThatFingerprintSendsNothingMoreAndDropsTheSwitch() = runTest {
    reads()
    transport.answer(switch2, 200, switching(change()))
    transport.answer(live2, 403, """{"error":"Install it from your device.","code":"signature_required"}""")
    val m = model()
    val use = async(start = CoroutineStart.UNDISPATCHED) { m.useVersion(v2, "refunds-1") }
    asked(m)
    auth.confirms = false
    m.answerTapInstall(true)
    assertFalse(use.await())
    assertEquals("never sent again, signed or not", 1, transport.requestsTo(live2).size)
    assertEquals(1, transport.requestsTo(cancel).size)
  }

  /** Any other refusal of a tap install is said, and nothing is retried: no fingerprint, no second POST. */
  @Test fun anyOtherRefusalOfATapIsSaidAndNeverRetried() = runTest {
    for ((status, body) in listOf(
      403 to """{"error":"Use your phone's screen lock.","code":"critical_key_required"}""",
      409 to """{"error":"A run is going.","code":"blocked"}""",
      403 to """{"error":"Not yours."}""",
    )) {
      transport.reset()
      auth.asked.clear()
      reads()
      transport.answer(switch2, 200, switching(change()))
      transport.answer(live2, status, body)
      val m = model()
      val use = async(start = CoroutineStart.UNDISPATCHED) { m.useVersion(v2, "refunds-1") }
      asked(m)
      m.answerTapInstall(true)
      assertFalse(body, use.await())
      assertEquals(body, 1, transport.requestsTo(live2).size)
      assertTrue(body, auth.asked.isEmpty())
      assertNotNull("never silent: $body", m.state.value.versionErrors["refunds-1"])
    }
  }

  /** Condition 1: only tafs cloud's `change` makes a tap. One that widens, one the app can't read, or none asks for the fingerprint. */
  @Test fun aChangeThatWidensOrCantBeReadAsksTheFingerprintAndSigns() = runTest {
    for (sent in listOf(change(kind = "widen"), change(confirm = "fingerprint"), change(kind = "brand_new"), """{"confirm":"tap"}""", "\"tap\"", null)) {
      transport.reset()
      auth.asked.clear()
      reads()
      transport.answer(switch2, 200, switching(sent))
      transport.answer(live2, 200, """{"live":2}""")
      val m = model()
      assertTrue("$sent", m.useVersion(v2, "refunds-1"))
      assertNull("$sent", m.tapInstall.value)
      assertEquals("$sent", listOf("Use version 2 of Refunds"), auth.asked)
      assertTrue("$sent", verifies(0))
    }
  }

  @Test fun theChangeIsReadLeniently() {
    assertNull(VersionChange.of(null))
    assertNull(VersionChange.of(JsonPrimitive("tap")))
    val none = VersionChange.of(buildJsonObject { put("kind", 3); put("confirm", true) })!!
    assertEquals("widen", none.kind)
    assertEquals("fingerprint", none.confirm)
    assertFalse(none.installsOnTap)
    assertTrue(VersionChange("words", confirm = "tap").installsOnTap)
    assertTrue(VersionChange("narrow", confirm = "tap").installsOnTap)
    assertFalse(VersionChange("widen", confirm = "tap").installsOnTap)
    assertFalse(VersionChange("words", confirm = "fingerprint").installsOnTap)
  }
}
