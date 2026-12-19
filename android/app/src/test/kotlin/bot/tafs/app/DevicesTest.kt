package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import java.security.KeyFactory
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.time.Instant
import java.util.Base64
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Settings, Devices: the devices signed in as this person, and signing another one out behind a confirmation. */
class DevicesTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val t0 = Instant.parse("2026-10-28T09:00:00Z")

  private val devices = """{"devices":[
    {"id":"dev_1","name":"tafs on Android phone","last_used_at":"2026-10-28T08:00:00Z","this_device":true},
    {"id":"dev_2","name":"Ana's iPhone","last_seen_at":"2026-10-27T08:00:00Z"}]}"""

  private fun verifies(publicDER: ByteArray, message: ByteArray, signatureBase64: String): Boolean {
    val key = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(publicDER))
    return Signature.getInstance("SHA256withECDSA").run { initVerify(key); update(message); verify(Base64.getDecoder().decode(signatureBase64)) }
  }

  private fun signature(request: bot.tafs.app.kiff.HttpRequest): Pair<String, String> =
    request.headers.getValue("KIFF-Device-Signature").split(",").let { it[0].removePrefix("t=") to it[1].removePrefix("v1=") }

  private suspend fun model(approvalKey: Boolean = true): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":[]}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    if (approvalKey) secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    return testModel(auth = auth, transport = transport, secrets = secrets, signer = signer, clock = { t0 }, start = false).also { it.restore(); it.refresh() }
  }

  @Test fun theListShowsEachDeviceAndWhichIsThisOne() = runTest {
    transport.answer("GET /v1/me/devices", 200, devices)
    val m = model()
    m.refreshDevices()
    val list = m.state.value.devices
    assertEquals(listOf("dev_1", "dev_2"), list.map { it.id })
    assertTrue(list[0].thisDevice)
    assertEquals("2026-10-27T08:00:00Z", list[1].lastSeenAt)
  }

  @Test fun anotherDeviceIsSignedOutBehindAConfirmationAndTheListIsReadAgain() = runTest {
    transport.answer("GET /v1/me/devices", 200, devices)
    transport.answer("DELETE /v1/me/devices/dev_2", 204, "")
    val m = model()
    m.refreshDevices()
    val reads = transport.requestsTo("GET /v1/me/devices").size
    assertTrue(m.removeDevice(m.state.value.devices[1]))
    // One fingerprint, the approval key's: removing a device that holds an approval key takes an approval at KIFF.
    assertEquals(listOf("Sign Ana's iPhone out of your account"), auth.asked)
    assertEquals(listOf("Sign Ana's iPhone out of your account"), auth.fingerprints)
    val sent = transport.requestsTo("DELETE /v1/me/devices/dev_2").single()
    val (at, sig) = signature(sent)
    val message = KiffClient.requestMessage("t_01", "DELETE", "/v1/me/devices/dev_2", ByteArray(0), at)
    assertTrue("the approval key signs it", verifies(signer.approvalPublicKeyDER, message, sig))
    assertFalse(verifies(signer.publicKeyDER, message, sig))
    assertEquals("read again after", reads + 1, transport.requestsTo("GET /v1/me/devices").size)
  }

  @Test fun anOpenApprovalWindowNeverCoversSigningADeviceOut() = runTest {
    transport.answer("DELETE /v1/me/devices/dev_2", 204, "")
    val signed = mutableListOf<String>()
    val c = KiffClient(transport, token = "tok").also {
      it.tenant = "t_01"
      it.setupSigner = { m -> signed += "device:" + String(m).lines().first(); "dev" }
      it.approvalSigner = { built -> signed += "approval:" + String(built()).lines().first(); "app" }
      it.window = bot.tafs.app.kiff.ApprovalWindow("win_abcdefghijklmnopqrstuvwxyz", open = true)
    }
    c.removeDevice("dev_2")
    assertEquals(listOf("approval:kiff.request.v1"), signed)
    assertTrue(KiffClient.grantsAuthority("DELETE", "/v1/me/devices/dev_2"))
    assertFalse("the list isn't a device", KiffClient.grantsAuthority("DELETE", "/v1/me/devices/"))
    assertFalse(KiffClient.grantsAuthority("DELETE", "/v1/me/devices/dev_2/extra"))
  }

  /** KIFF's `ask_paused`, read leniently: only a JSON true is paused; absent, false, a string or a number offer nothing. */
  @Test fun aComputersPausedAsksAreKiffsWordAndReadOnlyAsATrue() {
    fun read(field: String) = KiffClient.json.decodeFromString(bot.tafs.app.kiff.Device.serializer(), """{"id":"dev_3"$field}""").askPaused
    assertTrue(read(""","ask_paused":true"""))
    assertFalse(read(""","ask_paused":false"""))
    assertFalse("absent", read(""))
    assertFalse("a string isn't a boolean", read(""","ask_paused":"true""""))
    assertFalse("a number isn't a boolean", read(""","ask_paused":1"""))
  }

  /**
   * Letting a paused computer ask again is signed by the approval key behind its fingerprint, never inside an approval window,
   * as a device's removal is, with an empty body to the one device's lift (`POST /v1/me/devices/{id}/lift-ask-pause`).
   */
  @Test fun liftingAComputersPauseIsSignedByTheApprovalKeyNeverInAWindow() = runTest {
    transport.answer("POST /v1/me/devices/dev_3/lift-ask-pause", 204, "")
    val signed = mutableListOf<String>()
    val c = KiffClient(transport, token = "tok").also {
      it.tenant = "t_01"
      it.setupSigner = { m -> signed += "device:" + String(m).lines().first(); "dev" }
      it.approvalSigner = { built -> signed += "approval:" + String(built()).lines().first(); "app" }
      it.window = bot.tafs.app.kiff.ApprovalWindow("win_abcdefghijklmnopqrstuvwxyz", open = true)
    }
    c.liftAskPause("dev_3")
    assertEquals(listOf("approval:kiff.request.v1"), signed)
    assertEquals("{}", String(transport.requestsTo("POST /v1/me/devices/dev_3/lift-ask-pause").single().body!!))
    assertTrue(KiffClient.grantsAuthority("POST", "/v1/me/devices/dev_3/lift-ask-pause"))
    assertTrue(KiffClient.signsSetup("/v1/me/devices/dev_3/lift-ask-pause"))
    assertFalse("no device", KiffClient.grantsAuthority("POST", "/v1/me/devices//lift-ask-pause"))
    assertFalse("nothing after the lift", KiffClient.grantsAuthority("POST", "/v1/me/devices/dev_3/lift-ask-pause/x"))
    assertFalse("only the lift", KiffClient.grantsAuthority("POST", "/v1/me/devices/dev_3/other"))
  }

  private val pausedComputer = """{"devices":[
    {"id":"dev_1","name":"tafs on Android phone","this_device":true},
    {"id":"dev_2","name":"Ana's Mac","ask_paused":true},
    {"id":"dev_3","name":"Ana's PC","ask_paused":false}]}"""

  /**
   * A computer KIFF paused is let ask again behind one fingerprint, its reason the button's words, signed by the approval key
   * with an empty body, and Devices is read again, so the row says what KIFF now holds.
   */
  @Test fun aPausedComputerIsLetAskAgainSignedByTheApprovalKeyAndDevicesIsReadAgain() = runTest {
    transport.answer("GET /v1/me/devices", 200, pausedComputer)
    transport.answer("POST /v1/me/devices/dev_2/lift-ask-pause", 204, "")
    val m = model()
    m.refreshDevices()
    val reads = transport.requestsTo("GET /v1/me/devices").size
    assertTrue(m.liftAskPause(m.state.value.devices[1]))
    assertEquals(listOf(bot.tafs.app.model.Words.Approval.letAskAgain), auth.fingerprints)
    val sent = transport.requestsTo("POST /v1/me/devices/dev_2/lift-ask-pause").single()
    val (at, sig) = signature(sent)
    val message = KiffClient.requestMessage("t_01", "POST", "/v1/me/devices/dev_2/lift-ask-pause", "{}".toByteArray(), at)
    assertTrue("the approval key signs it", verifies(signer.approvalPublicKeyDER, message, sig))
    assertEquals("read again after", reads + 1, transport.requestsTo("GET /v1/me/devices").size)
  }

  /** Only a row KIFF marks paused is let ask again: another computer, or this phone, sends nothing and asks for no finger. */
  @Test fun onlyARowKiffMarksPausedIsLetAskAgain() = runTest {
    transport.answer("GET /v1/me/devices", 200, pausedComputer)
    val m = model()
    m.refreshDevices()
    assertFalse("not paused", m.liftAskPause(m.state.value.devices[2]))
    assertFalse("this phone", m.liftAskPause(m.state.value.devices[0]))
    assertTrue(auth.fingerprints.isEmpty())
    assertTrue(transport.requests.none { it.url.contains("lift-ask-pause") })
  }

  /** KIFF's refusal (another phone's computer) says it didn't go through, and Devices is read again. */
  @Test fun aRefusedLiftSaysItDidntGoThroughAndReadsDevicesAgain() = runTest {
    transport.answer("GET /v1/me/devices", 200, pausedComputer)
    transport.answer("POST /v1/me/devices/dev_2/lift-ask-pause", 403, """{"error":"not_its_phone","detail":"only the phone this computer asks lifts its pause"}""")
    val m = model()
    m.refreshDevices()
    val reads = transport.requestsTo("GET /v1/me/devices").size
    assertFalse(m.liftAskPause(m.state.value.devices[1]))
    val said = m.state.value.devicesError
    assertNotNull(said)
    assertTrue("names what didn't go through: $said", said!!.contains(bot.tafs.app.model.Words.Approval.letAskAgain))
    assertEquals("read again after", reads + 1, transport.requestsTo("GET /v1/me/devices").size)
  }

  @Test fun aSessionWithNoApprovalKeyConfirmsHereAndTheDeviceKeySigns() = runTest {
    transport.answer("GET /v1/me/devices", 200, devices)
    transport.answer("DELETE /v1/me/devices/dev_2", 204, "")
    val m = model(approvalKey = false)
    m.refreshDevices()
    assertTrue(m.removeDevice(m.state.value.devices[1]))
    assertEquals(listOf("Sign Ana's iPhone out of your account"), auth.asked)
    val sent = transport.requestsTo("DELETE /v1/me/devices/dev_2").single()
    val (at, sig) = signature(sent)
    assertTrue("KIFF decides whether it takes it", verifies(signer.publicKeyDER, KiffClient.requestMessage("t_01", "DELETE", "/v1/me/devices/dev_2", ByteArray(0), at), sig))
  }

  @Test fun aViewOnlyPhoneIsToldWhichDeviceCanSignAnotherOut() = runTest {
    transport.answer("GET /v1/me/devices", 200, devices)
    transport.answer("DELETE /v1/me/devices/dev_2", 403, """{"error":"view_only","message":"this device can't approve: approve on your phone, or pair this device from it"}""")
    val m = model(approvalKey = false)
    m.refreshDevices()
    assertFalse(m.removeDevice(m.state.value.devices[1]))
    assertEquals("To sign another device out, use a device that can approve.", m.state.value.devicesError)
  }

  @Test fun anyOtherRefusalStillSaysWhatDidntGoThrough() = runTest {
    transport.answer("GET /v1/me/devices", 200, devices)
    transport.answer("DELETE /v1/me/devices/dev_2", 409, """{"error":"conflict"}""")
    val m = model(approvalKey = false)
    m.refreshDevices()
    assertFalse(m.removeDevice(m.state.value.devices[1]))
    assertTrue(m.state.value.devicesError!!.startsWith("“Sign Ana's iPhone out of your account” didn't go through"))
  }

  @Test fun kiffAskingForTheApprovalKeySaysApprovingNeedsANewSignIn() = runTest {
    transport.answer("GET /v1/me/devices", 200, devices)
    transport.answer("DELETE /v1/me/devices/dev_2", 403, """{"error":"approval_key_required"}""")
    val m = model(approvalKey = false)
    m.refreshDevices()
    assertFalse(m.removeDevice(m.state.value.devices[1]))
    assertEquals(KiffClient.APPROVAL_KEY_LOST, m.state.value.devicesError)
  }

  @Test fun eachDeviceIsCalledWhatKiffNamesItInTheAppsLanguage() = runTest {
    // KIFF's display_name, drawn from the device's kind in the app's language; the name it gave at sign-in (in whatever
    // language the app had then) only from a KIFF that sends none.
    transport.answer("GET /v1/me/devices", 200, """{"devices":[
      {"id":"dev_1","name":"tafs en iPad","display_name":"tafs on iPad","this_device":true},
      {"id":"dev_2","name":"Ana's iPhone"}]}""")
    val m = model()
    m.refreshDevices()
    assertEquals(listOf("tafs on iPad", "Ana's iPhone"), m.state.value.devices.map { it.shown })
  }

  @Test fun thisDeviceIsNeverSignedOutFromTheList() = runTest {
    transport.answer("GET /v1/me/devices", 200, devices)
    val m = model()
    m.refreshDevices()
    assertFalse(m.removeDevice(m.state.value.devices[0]))
    assertTrue(auth.asked.isEmpty())
    assertTrue(transport.requestsTo("DELETE /v1/me/devices/dev_1").isEmpty())
  }

  @Test fun backingOutSignsNothingOut() = runTest {
    transport.answer("GET /v1/me/devices", 200, devices)
    val m = model()
    m.refreshDevices()
    auth.confirms = false
    assertFalse(m.removeDevice(m.state.value.devices[1]))
    assertTrue(transport.requestsTo("DELETE /v1/me/devices/dev_2").isEmpty())
  }

  @Test fun aClosedPromptSignsNothingOutAndSaysCancelled() = runTest {
    transport.answer("GET /v1/me/devices", 200, devices)
    val m = model()
    m.refreshDevices()
    auth.fails = bot.tafs.app.signing.PromptClosed()
    assertFalse(m.removeDevice(m.state.value.devices[1]))
    assertTrue(transport.requestsTo("DELETE /v1/me/devices/dev_2").isEmpty())
    assertEquals("Cancelled. Nothing changed.", m.state.value.devicesError)
  }

  @Test fun aRefusalSaysWhatDidntGoThrough() = runTest {
    transport.answer("GET /v1/me/devices", 200, devices)
    transport.answer("DELETE /v1/me/devices/dev_2", 403, """{"error":"forbidden"}""")
    val m = model()
    m.refreshDevices()
    assertFalse(m.removeDevice(m.state.value.devices[1]))
    assertTrue(m.state.value.devicesError!!.startsWith("“Sign Ana's iPhone out of your account” didn't go through"))
  }
}
