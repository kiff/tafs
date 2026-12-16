package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.ApprovalWindow
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.PairQr
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.MessageDigest
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.security.spec.X509EncodedKeySpec
import java.time.Instant
import java.util.Base64
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Pairing a computer (KIFF's pairing contract): the phone reads the computer's QR, shows the check code both screens
 * show, and on the person's yes signs the QR's fields to KIFF with its approval key. KIFF decides whether it's paired.
 */
class PairingTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val t0 = Instant.parse("2026-11-14T18:00:00Z")

  private fun key(): ByteArray = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair().public.encoded
  private fun url(bytes: ByteArray) = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
  private val device = key()
  private val approval = key()

  private fun qrText(
    v: String = "kiff.pair.v1",
    pub: String? = url(device),
    approvalPub: String? = url(approval),
    name: String = "tafs on this Windows PC",
    nonce: String = url(ByteArray(32) { it.toByte() }),
    exp: String = "2026-11-14T18:05:00Z",
  ): String = buildString {
    append("""{"v":"$v",""")
    pub?.let { append(""""pub":"$it",""") }
    approvalPub?.let { append(""""approval_pub":"$it",""") }
    append(""""name":"$name","platform":"windows","kind":"${if (approvalPub != null) "hello" else "passkey"}","nonce":"$nonce","exp":"$exp"}""")
  }

  private suspend fun model(approvalKey: Boolean = true, scope: kotlinx.coroutines.CoroutineScope? = null): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":[]}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
    transport.answer("GET /v1/me/devices", 200, """{"devices":[{"id":"dev_1","name":"tafs on Android phone","this_device":true}]}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    if (approvalKey) secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    return testModel(auth = auth, transport = transport, secrets = secrets, signer = signer, clock = { t0 }, start = false, scope = scope).also { it.restore(); it.refresh() }
  }

  private fun verifies(publicDER: ByteArray, message: ByteArray, signatureBase64: String): Boolean {
    val key = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(publicDER))
    return Signature.getInstance("SHA256withECDSA").run { initVerify(key); update(message); verify(Base64.getDecoder().decode(signatureBase64)) }
  }

  // MARK: The QR and its check code

  @Test fun base32IsRfc4648WithoutPadding() {
    // RFC 4648 §10's vectors, padding dropped.
    listOf("" to "", "f" to "MY", "fo" to "MZXQ", "foo" to "MZXW6", "foob" to "MZXW6YQ", "fooba" to "MZXW6YTB", "foobar" to "MZXW6YTBOI").forEach { (text, want) ->
      assertEquals(text, want, PairQr.base32(text.toByteArray()))
    }
  }

  /** The formula's parts, on random keys; [theCheckCodeMatchesAFixedVector] is what ties it to every other implementation. */
  @Test fun theCheckCodeIsTheFirstSixOfBase32OfBothKeysHashed() {
    val qr = PairQr.read(qrText())!!
    val want = PairQr.base32(MessageDigest.getInstance("SHA-256").digest(device + approval)).take(6)
    assertEquals(want, qr.checkCode)
    assertEquals(6, qr.checkCode!!.length)
    assertTrue(qr.checkCode!!.all { it in "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567" })
    // A computer with no approval key (a passkey): its device key alone.
    val passkey = PairQr.read(qrText(approvalPub = null))!!
    assertEquals(PairQr.base32(MessageDigest.getInstance("SHA-256").digest(device)).take(6), passkey.checkCode)
    // Another approval key, another code: a page showing its own QR shows another code.
    assertNotEquals(qr.checkCode, PairQr.read(qrText(approvalPub = url(key())))!!.checkCode)
  }

  /**
   * A fixed vector, worked out outside the app: the P-256 public keys of private keys 1 and 2, as SPKI DER, and the code from
   * Python's hashlib and base64.b32encode. Every implementation of §5.2 must give these two codes literally.
   */
  @Test fun theCheckCodeMatchesAFixedVector() {
    fun hex(text: String) = text.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
    val pub = hex("3059301306072a8648ce3d020106082a8648ce3d030107034200046b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c2964fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5")
    val approvalPub = hex("3059301306072a8648ce3d020106082a8648ce3d030107034200047cf27b188d034f7e8a52380304b51ac3c08969e277f21b35a60b48fc4766997807775510db8ed040293d9ac69f7430dbba7dade63ce982299e04b79d227873d1")
    assertEquals("H6SJNU", PairQr.read(qrText(pub = url(pub), approvalPub = url(approvalPub)))!!.checkCode)
    assertEquals("LTJFF6", PairQr.read(qrText(pub = url(pub), approvalPub = null))!!.checkCode)
    // A software-keyed computer's code is over pub alone, whatever else its QR carries.
    assertEquals("LTJFF6", PairQr.read(qrText(pub = url(pub), approvalPub = url(approvalPub)).replace("\"exp\":", "\"key_store\":\"software\",\"exp\":"))!!.checkCode)
    // A computer's own passkey (Windows Hello) takes approval_pub's place: the same keys, the same code.
    val windows = PairQr.read(windowsQr(url(pub), url(approvalPub)))!!
    assertEquals("H6SJNU", windows.checkCode)
  }

  /** A Windows computer as §5.1 has it: `kind: "passkey"`, no approval key, and its own platform passkey. */
  private fun windowsQr(pub: String = url(device), credentialKey: String = url(approval), credentialId: String = "Y3JlZF8x") =
    qrText(pub = pub, approvalPub = null).replace("\"exp\":", "\"credential\":{\"id\":\"$credentialId\",\"public_key\":\"$credentialKey\"},\"exp\":")

  @Test fun aComputersOwnPasskeyIsCarriedCoveredAndWorded() {
    val qr = PairQr.read(windowsQr())!!
    assertEquals("passkey", qr.kind)
    // The code covers the passkey the pairing registers, not the device key alone.
    assertEquals(PairQr.base32(MessageDigest.getInstance("SHA-256").digest(device + approval)).take(6), qr.checkCode)
    assertNotEquals(PairQr.read(qrText(approvalPub = null))!!.checkCode, qr.checkCode)
    val credential = qr.body().getValue("credential").jsonObject
    assertEquals("Y3JlZF8x", credential.getValue("id").jsonPrimitive.content)
    assertEquals(url(approval), credential.getValue("public_key").jsonPrimitive.content)
    assertNull("a credential with no id", PairQr.read(windowsQr(credentialId = "")))
    assertNull("a credential key that isn't base64url", PairQr.read(windowsQr(credentialKey = "%%%")))
    val windows = qr.copy(platform = "windows")
    assertTrue(bot.tafs.app.views.pairGives(windows).endsWith("with Windows Hello."))
  }

  @Test fun theAlertSaysWhatPairingGivesByWhatApprovesOnTheComputer() {
    val hello = PairQr.read(qrText())!!
    assertEquals("tafs on this Windows PC will be able to approve your tafs' actions with Windows Hello.", bot.tafs.app.views.pairGives(hello))
    assertTrue(bot.tafs.app.views.pairGives(PairQr.read(qrText().replace("\"kind\":\"hello\"", "\"kind\":\"enclave\""))!!).endsWith("with Touch ID."))
    assertTrue(bot.tafs.app.views.pairGives(PairQr.read(qrText(approvalPub = null))!!).endsWith("with a passkey."))
  }

  // The title names no device: whatever the other device calls itself never comes before the code (as on iOS).
  @Test fun theApproveSheetsTitleNamesNoDevice() {
    val qr = PairQr.read(qrText())!!
    assertEquals("Add a device", bot.tafs.app.views.pairTitle())
    assertFalse(bot.tafs.app.views.pairTitle().contains(qr.name))
  }

  // The name is only what the other device says it is; the check code on its screen is what binds the yes, so it comes first.
  @Test fun theApproveSheetShowsTheCheckCodeFirstThenTheOwnersLineAndTheNameAsAClaim() {
    val qr = PairQr.read(qrText())!!
    val lines = bot.tafs.app.views.pairLines(qr)
    assertEquals(5, lines.size)
    assertEquals(bot.tafs.app.model.Words.Settings.Devices.pairCheck(code = qr.checkCode.orEmpty()), lines[0])
    assertTrue(lines[0], lines[0].contains(qr.checkCode!!))
    assertEquals("Add this device to your account. Only this device; nothing else changes.", lines[1])
    // The name is what the device says it is, beside the code that proves which one it is.
    assertEquals("It calls itself ${qr.name}.", lines[2])
    assertEquals(bot.tafs.app.views.pairGives(qr), lines[3])
    assertEquals(bot.tafs.app.model.Words.Settings.Devices.pairOnlyNow, lines[4])
  }

  // A phone always signs in with KIFF itself, so only a tablet offers being added from the person's phone.
  @Test fun onlyATabletOffersBeingAddedFromThePersonsPhone() {
    assertFalse(bot.tafs.app.views.offersPairSignIn(tablet = false))
    assertTrue(bot.tafs.app.views.offersPairSignIn(tablet = true))
  }

  @Test fun aComputerWithASoftwareKeyIsSaidToSendItsApprovalsToThisPhone() {
    val mac = PairQr.read(qrText(approvalPub = null).replace("\"platform\":\"windows\"", "\"platform\":\"macos\"").replace("\"exp\":", "\"key_store\":\"software\",\"exp\":").replace("tafs on this Windows PC", "tafs on this Mac"))!!
    assertEquals("tafs on this Mac will show your tafs and send approvals to this phone.", bot.tafs.app.views.pairGives(mac))
    // A passkey computer without a software key still approves with a passkey.
    assertTrue(bot.tafs.app.views.pairGives(PairQr.read(qrText(approvalPub = null))!!).endsWith("with a passkey."))
  }

  @Test fun aCodeKiffPairedThatIsntTheOneCheckedIsSaid() {
    val qr = PairQr.read(qrText())!!
    val code = qr.checkCode!!
    assertEquals("tafs on this Windows PC is paired. It showed $code.", bot.tafs.app.kiff.pairedLine(qr, bot.tafs.app.kiff.Pairing("pair_1", code, "")))
    assertEquals("tafs on this Windows PC is paired. It showed $code.", bot.tafs.app.kiff.pairedLine(qr, bot.tafs.app.kiff.Pairing("pair_1", "", "")))
    val other = if (code == "AAAAAA") "BBBBBB" else "AAAAAA"
    assertEquals(
      "KIFF paired tafs on this Windows PC with the code $other, not $code as checked. If that isn't your computer, sign it out here.",
      bot.tafs.app.kiff.pairedLine(qr, bot.tafs.app.kiff.Pairing("pair_1", other, "")),
    )
  }

  /** A new Android phone being added from this one: `platform: "android"`, `kind: "keystore"`, its own approval key. */
  private fun phoneQr() = qrText().replace("\"platform\":\"windows\",\"kind\":\"hello\"", "\"platform\":\"android\",\"kind\":\"keystore\",\"device_kind\":\"android_tablet\"")
    .replace("tafs on this Windows PC", "Ana's tablet")

  @Test fun aPhoneOrTabletIsAddedTheSameWayAndWordedAsOne() {
    val qr = PairQr.read(phoneQr())!!
    assertTrue(qr.isPhone)
    assertEquals("keystore", qr.kind)
    // The check code is the same formula: the same keys, the same code.
    assertEquals(PairQr.base32(MessageDigest.getInstance("SHA-256").digest(device + approval)).take(6), qr.checkCode)
    assertEquals("android_tablet", qr.body().getValue("device_kind").jsonPrimitive.content)
    assertFalse(PairQr.read(qrText())!!.body().containsKey("device_kind"))
    assertFalse(PairQr.read(qrText())!!.isPhone)
    assertEquals("Ana's tablet will be able to approve your tafs' actions.", bot.tafs.app.views.pairGives(qr))
  }

  @Test fun theCheckCodeIsTheSameForAPaddedKey() {
    val padded = Base64.getUrlEncoder().encodeToString(device)
    assertEquals(PairQr.read(qrText())!!.checkCode, PairQr.read(qrText(pub = padded))!!.checkCode)
  }

  @Test fun onlyAComputerAskingToBePairedIsRead() {
    assertNotNull(PairQr.read(qrText()))
    assertNull("another version", PairQr.read(qrText(v = "kiff.pair.v2")))
    assertNull("no device key", PairQr.read(qrText(pub = null)))
    assertNull("a key that isn't base64url", PairQr.read(qrText(pub = "not a key!")))
    assertNull("an approval key that isn't base64url", PairQr.read(qrText(approvalPub = "%%%")))
    assertNull("no name", PairQr.read(qrText(name = "")))
    assertNull("no nonce", PairQr.read(qrText(nonce = "")))
    assertNull("no expiry", PairQr.read(qrText(exp = "")))
    assertNull("a kind the phone can't word", PairQr.read(qrText().replace("\"kind\":\"hello\"", "\"kind\":\"usb\"")))
    assertNull("a web address", PairQr.read("https://example.com/pair"))
    assertNull("not JSON at all", PairQr.read("K7Q2MX"))
  }

  @Test fun theBodyIsTheQrsFieldsAsTheyCame() {
    val body = PairQr.read(qrText())!!.body()
    assertEquals(setOf("v", "pub", "approval_pub", "name", "platform", "kind", "nonce", "exp"), body.keys)
    assertEquals(url(device), body.getValue("pub").jsonPrimitive.content)
    // A passkey computer sends no approval key, not an empty one.
    assertFalse(PairQr.read(qrText(approvalPub = null))!!.body().containsKey("approval_pub"))
    assertFalse(PairQr.read(qrText(approvalPub = null))!!.body().containsKey("key_store"))
    // A computer whose device key is in software says so (§1.1), and KIFF gets it as it came.
    val software = PairQr.read(qrText(approvalPub = null).replace("\"exp\":", "\"key_store\":\"software\",\"exp\":"))!!
    assertEquals("software", software.keyStore)
    assertEquals("software", software.body().getValue("key_store").jsonPrimitive.content)
  }

  // MARK: Pairing

  @Test fun pairingIsSignedByTheApprovalKeyBehindAFingerprintThatNamesTheComputer() = runTest {
    transport.answer("POST /v1/me/pairings", 201, """{"pairing":{"id":"pair_1","code":"K7Q2MX","expires":"2026-11-14T18:05:00Z"}}""")
    val m = model()
    val reads = transport.requestsTo("GET /v1/me/devices").size
    val qr = PairQr.read(qrText())!!
    val pairing = m.pairComputer(qr)
    assertEquals("pair_1", pairing?.id)
    assertEquals("K7Q2MX", pairing?.code)
    assertEquals(listOf("Pair tafs on this Windows PC: it can approve actions"), auth.asked)
    val sent = transport.requestsTo("POST /v1/me/pairings").single()
    val body = Json.parseToJsonElement(String(sent.body!!)).jsonObject
    assertEquals(qr.body(), JsonObject(body))
    val (at, sig) = sent.headers.getValue("KIFF-Device-Signature").split(",").let { it[0].removePrefix("t=") to it[1].removePrefix("v1=") }
    val message = KiffClient.requestMessage("t_01", "POST", "/v1/me/pairings", sent.body!!, at)
    assertTrue("only the approval key grants approval authority", verifies(signer.approvalPublicKeyDER, message, sig))
    assertFalse(verifies(signer.publicKeyDER, message, sig))
    assertEquals("the computer is listed once paired", reads + 1, transport.requestsTo("GET /v1/me/devices").size)
    assertNull(m.state.value.devicesError)
  }

  @Test fun anOpenApprovalWindowNeverCoversAPairing() = runTest {
    transport.answer("POST /v1/me/pairings", 201, """{"pairing":{"id":"pair_1","code":"K7Q2MX","expires":"2026-11-14T18:05:00Z"}}""")
    val signed = mutableListOf<String>()
    val c = KiffClient(transport, token = "tok").also {
      it.tenant = "t_01"
      it.setupSigner = { m -> signed += "device:" + String(m).lines().first(); "dev" }
      it.approvalSigner = { built -> signed += "approval:" + String(built()).lines().first(); "app" }
      it.window = ApprovalWindow("win_abcdefghijklmnopqrstuvwxyz", open = true)
    }
    c.pair(PairQr.read(qrText())!!)
    assertEquals(listOf("approval:kiff.request.v1"), signed)
    val header = transport.requestsTo("POST /v1/me/pairings").single().headers.getValue("KIFF-Device-Signature")
    assertTrue(header, header.contains(",v1=app") && !header.contains("w="))
    assertTrue(KiffClient.grantsAuthority("POST", KiffClient.PAIRINGS))
  }

  @Test fun putTheFingerprintAwayAndNothingIsSent() = runTest {
    val m = model()
    auth.confirms = false
    assertNull(m.pairComputer(PairQr.read(qrText())!!))
    assertTrue(transport.requestsTo("POST /v1/me/pairings").isEmpty())
    assertNull(m.state.value.devicesError)
  }

  @Test fun withoutTheApprovalKeyNothingIsSentAndItSaysWhy() = runTest {
    val m = model(approvalKey = false)
    assertNull(m.pairComputer(PairQr.read(qrText())!!))
    assertTrue(transport.requestsTo("POST /v1/me/pairings").isEmpty())
    assertEquals(KiffClient.APPROVAL_KEY_LOST, m.state.value.devicesError)
  }

  @Test fun eachRefusalSaysWhatToDo() = runTest {
    val m = model()
    val qr = PairQr.read(qrText())!!
    listOf(
      Triple(400, "pairing_expired", "The code on your computer expired."),
      Triple(409, "pairing_used", "That code was used already."),
      Triple(409, "key_registered", "That computer is already paired."),
      Triple(400, "invalid_pairing", "KIFF couldn't read that code."),
    ).forEach { (status, code, words) ->
      transport.answer("POST /v1/me/pairings", status, """{"error":"$code"}""")
      assertNull(m.pairComputer(qr))
      val said = m.state.value.devicesError!!
      assertTrue(said, said.startsWith("“Add a device” didn't go through") && said.contains(words))
    }
  }

  @Test fun kiffsOwnWordsComeFirst() = runTest {
    val m = model()
    transport.answer("POST /v1/me/pairings", 409, """{"error":"pairing_used","words":"This computer's code was already approved from another phone."}""")
    assertNull(m.pairComputer(PairQr.read(qrText())!!))
    assertTrue(m.state.value.devicesError!!.contains("This computer's code was already approved from another phone."))
  }

  // MARK: Add a device, held by the model

  @Test fun aScannedPairingIsAskedAboutAndHeldByTheModel() = runTest {
    val m = model(scope = backgroundScope)
    val waiting = kotlinx.coroutines.CompletableDeferred<String?>()
    m.addDevice { waiting.await() }
    runCurrent()
    assertTrue("busy while the scanner is in front", m.state.value.pairBusy)
    // The scanner answers after the sheet may have gone and come back: the model has it either way.
    waiting.complete(qrText())
    runCurrent()
    assertEquals("tafs on this Windows PC", m.state.value.pairAsking?.name)
    assertNull(m.state.value.pairLine)
    assertFalse(m.state.value.pairBusy)
  }

  @Test fun aComputerKiffListsOnlyAfterItsOwnHalfIsReadUntilItShowsThenNoMore() = runTest {
    transport.answer("POST /v1/me/pairings", 201, """{"pairing":{"id":"pair_1","code":"K7Q2MX","expires":"2026-11-14T18:05:00Z"}}""")
    val m = model(scope = backgroundScope)
    m.refreshDevices()
    val phone = """{"id":"dev_1","name":"tafs on Android phone","this_device":true}"""
    val pc = """{"id":"dev_2","name":"tafs on this Windows PC"}"""
    // The computer finishes its half after the phone's yes: KIFF lists it from the third read on.
    transport.answer("GET /v1/me/devices", 200, """{"devices":[$phone]}""")
    transport.answer("GET /v1/me/devices", 200, """{"devices":[$phone]}""")
    transport.answer("GET /v1/me/devices", 200, """{"devices":[$phone,$pc]}""")
    val before = transport.requestsTo("GET /v1/me/devices").size
    m.addDevice { qrText() }
    runCurrent()
    m.confirmPairing()
    runCurrent()
    assertEquals("the read right after the yes", before + 1, transport.requestsTo("GET /v1/me/devices").size)
    assertEquals(listOf("dev_1"), m.state.value.devices.map { it.id })
    advanceTimeBy(AppModel.PAIR_FOLLOW_MS * 2 + 1)
    assertEquals(listOf("dev_1", "dev_2"), m.state.value.devices.map { it.id })
    val reads = transport.requestsTo("GET /v1/me/devices").size
    advanceTimeBy(AppModel.PAIR_FOLLOW_MS * AppModel.PAIR_FOLLOW_TRIES)
    assertEquals("listed: no more reads", reads, transport.requestsTo("GET /v1/me/devices").size)
  }

  @Test fun aComputerKiffNeverListsIsReadAtMostTheFollowsTimes() = runTest {
    transport.answer("POST /v1/me/pairings", 201, """{"pairing":{"id":"pair_1","code":"K7Q2MX","expires":"2026-11-14T18:05:00Z"}}""")
    val m = model(scope = backgroundScope)
    m.refreshDevices()
    val before = transport.requestsTo("GET /v1/me/devices").size
    m.addDevice { qrText() }
    runCurrent()
    m.confirmPairing()
    advanceTimeBy(AppModel.PAIR_FOLLOW_MS * (AppModel.PAIR_FOLLOW_TRIES + 5))
    assertEquals(before + 1 + AppModel.PAIR_FOLLOW_TRIES, transport.requestsTo("GET /v1/me/devices").size)
  }

  /**
   * Scanning a computer that's already this account's device (KIFF's `already_paired`, design §2b, the owner's OPPO test: "if
   * I've already given the access, that's a bug"): a success that changes nothing. The phone says so, in its own words, and
   * reads Devices once, with no follow: no new device is coming.
   */
  @Test fun aComputerThatsAlreadyPairedIsSaidSoAndNothingIsFollowed() = runTest {
    transport.answer("POST /v1/me/pairings", 200, """{"status":"already_paired","device":{"id":"dev_2","name":"tafs on this Mac"}}""")
    val m = model(scope = backgroundScope)
    m.refreshDevices()
    val before = transport.requestsTo("GET /v1/me/devices").size
    m.addDevice { qrText() }
    runCurrent()
    m.confirmPairing()
    advanceTimeBy(AppModel.PAIR_FOLLOW_MS * (AppModel.PAIR_FOLLOW_TRIES + 5))
    assertEquals(bot.tafs.app.model.Words.Pair.alreadyConnected, m.state.value.pairLine)
    assertNull(m.state.value.devicesError)
    assertEquals("read once, never followed", before + 1, transport.requestsTo("GET /v1/me/devices").size)
  }

  @Test fun kiffsAlreadyPairedAnswerIsReadAsItsOwnOutcome() {
    val p = bot.tafs.app.kiff.Pairing.read("""{"status":"already_paired","device":{"id":"dev_2","name":"tafs on this Mac"}}""".toByteArray())
    assertTrue(p.alreadyPaired)
    assertEquals("dev_2", p.device?.id)
    val fresh = bot.tafs.app.kiff.Pairing.read("""{"pairing":{"id":"pair_1","code":"K7Q2MX","expires":"2026-11-14T18:05:00Z"}}""".toByteArray())
    assertFalse(fresh.alreadyPaired)
    assertEquals("K7Q2MX", fresh.code)
  }

  @Test fun aQrThatIsntAPairingLeavesALineThatStays() = runTest {
    val m = model(scope = backgroundScope)
    m.addDevice { "https://kiff.dev/tafs" }
    runCurrent()
    assertNull(m.state.value.pairAsking)
    assertEquals("That QR code isn't a computer asking to be paired.", m.state.value.pairLine)
    // It stays until Devices closes.
    m.refreshDevices()
    assertEquals("That QR code isn't a computer asking to be paired.", m.state.value.pairLine)
    m.clearPairLine()
    assertNull(m.state.value.pairLine)
  }

  @Test fun aScannerThatFailsSaysSoAndOneClosedSaysNothing() = runTest {
    val m = model(scope = backgroundScope)
    m.addDevice { throw IllegalStateException("no module") }
    runCurrent()
    assertTrue(m.state.value.pairLine!!.startsWith("Couldn't open the scanner."))
    m.addDevice { null }
    runCurrent()
    assertNull(m.state.value.pairLine)
    assertNull(m.state.value.pairAsking)
  }

  @Test fun yesPairsWhatWasAskedAboutAndCancelSignsNothing() = runTest {
    transport.answer("POST /v1/me/pairings", 201, """{"pairing":{"id":"pair_1","code":"${PairQr.read(qrText())!!.checkCode}","expires":"2026-11-14T18:05:00Z"}}""")
    val m = model(scope = backgroundScope)
    m.addDevice { qrText() }
    runCurrent()
    m.cancelPairing()
    assertNull(m.state.value.pairAsking)
    assertTrue(transport.requestsTo("POST /v1/me/pairings").isEmpty())
    m.addDevice { qrText() }
    runCurrent()
    m.confirmPairing()
    runCurrent()
    assertEquals(1, transport.requestsTo("POST /v1/me/pairings").size)
    assertEquals("tafs on this Windows PC is paired. It showed ${PairQr.read(qrText())!!.checkCode}.", m.state.value.pairLine)
    assertFalse(m.state.value.pairBusy)
  }
}
