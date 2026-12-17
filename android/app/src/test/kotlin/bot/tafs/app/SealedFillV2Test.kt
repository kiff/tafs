package bot.tafs.app

import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.kiff.ChromePairing
import bot.tafs.app.kiff.ChromePins
import bot.tafs.app.kiff.ChromeSeal
import bot.tafs.app.kiff.ChromeSealKey
import bot.tafs.app.kiff.Grant
import bot.tafs.app.kiff.GrantBrowser
import bot.tafs.app.kiff.GrantRequest
import bot.tafs.app.kiff.SavedSignIns
import bot.tafs.app.kiff.SealedFillV2
import bot.tafs.app.kiff.SealedFillV2.Outcome
import bot.tafs.app.kiff.SealedFillV2.Refusal
import bot.tafs.app.kiff.SealedReleaseV2
import java.io.File
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.PrivateKey
import java.security.Signature
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Sealed fill v2's release on the phone (step 4's core): every refusal before the touch; one touch whose success alone makes the
 * unlock, opens the saved sign-in, seals it into this release and wipes it; a signature over each seal's digest.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class SealedFillV2Test {
  private class SoftCipher : SavedSignIns.ValueCipher {
    val key = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()
    var locked = false
    var decrypts = 0
    override fun encrypt(plain: ByteArray, aad: ByteArray): SavedSignIns.ValueCipher.Encrypted {
      val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key); updateAAD(aad) }
      return SavedSignIns.ValueCipher.Encrypted.Sealed(c.iv + c.doFinal(plain), false)
    }
    override fun keyState() = SavedSignIns.ValueCipher.KeyState.USABLE
    override fun decrypt(sealed: ByteArray, aad: ByteArray): SavedSignIns.ValueCipher.Result {
      decrypts++
      if (locked) return SavedSignIns.ValueCipher.Result.Locked
      val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, sealed, 0, 12)); updateAAD(aad) }
      return SavedSignIns.ValueCipher.Result.Plain(c.doFinal(sealed, 12, sealed.size - 12))
    }
  }

  private fun ec(): KeyPair = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
  private fun der(k: KeyPair, bytes: ByteArray): String =
    Base64.getEncoder().encodeToString(Signature.getInstance("SHA256withECDSA").run { initSign(k.private); update(bytes); sign() })
  private fun raw(k: KeyPair, bytes: ByteArray) = ChromePairing.rawSignature(Base64.getDecoder().decode(der(k, bytes)))!!

  private val context = ApplicationProvider.getApplicationContext<android.content.Context>()
  private val cipher = SoftCipher()
  private val store = SavedSignIns(context.getSharedPreferences(SavedSignIns.FILE, android.content.Context.MODE_PRIVATE), cipher)

  private val phone = ec()
  private val extensionSigning = ec()
  private val extensionSeal = ec()
  private val chrome = "chr_01"
  private val origin = "https://shop.example"
  private val now = 1_800_000_000_000L
  private val pin = ChromePins.Pin(extensionSigning.public.encoded, null)
  private val sealPub = ChromeSeal.raw(extensionSeal.public as ECPublicKey)
  private val sealKey = ChromePairing.base64Url(sealPub).let { pub ->
    ChromeSealKey.SealKey(chrome, pub, 5L, raw(extensionSigning, ChromeSealKey.signedBytes(chrome, pub, 5L)))
  }
  private val grants = listOf(
    Grant(
      id = "g_1",
      status = "connected",
      request = GrantRequest(browser = GrantBrowser(driver = GrantBrowser.EXTENSION, chrome = chrome, sites = listOf("shop.example"))),
      chromeSitesSig = raw(phone, ChromePairing.sitesBytes(chrome, "g_1", listOf("shop.example"))),
    ),
  )
  private val both = listOf(SealedReleaseV2.Field("f_user", "username"), SealedReleaseV2.Field("f_pass", "password"))
  private fun fill(origin: String = this.origin, fields: List<SealedReleaseV2.Field> = both, expiresAt: Long = now + 60_000) =
    SealedFillV2.Fill(chrome, "op_1", origin, "read_1", fields, expiresAt, "ab".repeat(32))

  private var touches = 0

  /** The approval key's signer as the card uses it: the touch, then [built], then the signature. */
  private val touch: suspend (() -> ByteArray) -> String = { built -> touches++; der(phone, built()) }
  private val noTouch: suspend (() -> ByteArray) -> String = { touches++; throw IllegalStateException("the prompt closed") }

  private val saved = store.save(origin, "rae@example.com".toByteArray(), "hunter2-long".toByteArray())!!

  private suspend fun release(
    fill: SealedFillV2.Fill = fill(),
    savedId: String? = saved.id,
    key: ChromeSealKey.SealKey? = sealKey,
    pin: ChromePins.Pin? = this.pin,
    sign: suspend (() -> ByteArray) -> String = touch,
    nonce: String = "n_1",
  ) = SealedFillV2.release(fill, setOf(chrome), grants, phone.public.encoded, now, key, pin, store, savedId, sign, nonce)

  private fun open(skR: PrivateKey, seal: ByteArray, aad: ByteArray): ByteArray {
    val enc = seal.copyOfRange(0, ChromeSeal.ENC_BYTES)
    val shared = ChromeSeal.sharedSecret(ChromeSeal.dh(skR, ChromeSeal.publicKey(enc)!!), enc + sealPub)
    val (key, nonce) = ChromeSeal.keySchedule(shared, ChromeSeal.INFO.toByteArray())
    val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, nonce)); updateAAD(aad) }
    return c.doFinal(seal, ChromeSeal.ENC_BYTES, seal.size - ChromeSeal.ENC_BYTES)
  }

  private fun unpad(p: ByteArray) = p.copyOfRange(2, 2 + (((p[0].toInt() and 0xff) shl 8) or (p[1].toInt() and 0xff))).toString(Charsets.UTF_8)

  @Test fun oneTouchSealsTheSavedSignInIntoThisReleaseAndSignsEachSealsDigest() = runTest {
    val r = (release() as Outcome.Done).release
    assertEquals(1, touches)
    assertEquals(1, cipher.decrypts)
    assertEquals("n_1", r.nonce)
    assertEquals(now + 60_000, r.exp)
    // The phone's signature covers the fields with each seal's digest.
    val signed = SealedReleaseV2.signedBytes(chrome, "op_1", origin, "read_1", r.fields, r.nonce, r.exp)
    assertTrue(ChromePairing.verifiesRaw(phone.public.encoded, signed, r.sig))
    val seals = r.seals.map { ChromePairing.base64UrlDecoded(it)!! }
    assertEquals(r.fields.map { it.sealSha256 }, seals.map { ChromeSeal.digest(it) })
    // Only the extension's key opens them, each at its own field and place, to its own part.
    val ctx = SealedReleaseV2.contextBytes(chrome, "op_1", origin, "read_1", both, r.nonce, r.exp)
    assertEquals("rae@example.com", unpad(open(extensionSeal.private, seals[0], ChromeSeal.aad(ctx, origin, "f_user", "username", 0))))
    assertEquals("hunter2-long", unpad(open(extensionSeal.private, seals[1], ChromeSeal.aad(ctx, origin, "f_pass", "password", 1))))
    assertTrue(runCatching { open(extensionSeal.private, seals[1], ChromeSeal.aad(ctx, origin, "f_user", "username", 0)) }.isFailure)
  }

  @Test fun everyRefusalComesBeforeAnyTouchAndOpensNothing() = runTest {
    val cases = listOf(
      Refusal.NoSavedSignIn to release(savedId = null),
      Refusal.NoSavedSignIn to release(savedId = "nope"),
      Refusal.SealKey(ChromeSealKey.Refusal.NOT_PINNED) to release(pin = null),
      Refusal.SealKey(ChromeSealKey.Refusal.NOT_SIGNED) to release(pin = ChromePins.Pin(ec().public.encoded, null)),
      Refusal.SealKey(ChromeSealKey.Refusal.OLDER) to release(pin = pin.copy(newestCreated = 6L)),
      Refusal.SealKey(ChromeSealKey.Refusal.NOT_A_KEY) to release(key = null),
      Refusal.Expired to release(fill = fill(expiresAt = now)),
      Refusal.Origin to release(fill = fill(origin = "https://SHOP.example/")),
      Refusal.NotConnected to release(fill = fill(origin = "https://other.example")),
      Refusal.Incomplete to release(fill = fill(fields = both.map { it.copy(sealSha256 = "x".repeat(43)) })),
      Refusal.Incomplete to release(fill = fill(fields = listOf(both[0], both[0]))),
    )
    for ((want, got) in cases) assertEquals(want, (got as Outcome.Refused).why)
    assertEquals(0, touches)
    assertEquals(0, cipher.decrypts)
  }

  @Test fun aSavedSignInForAnotherPortIsNoneForThisOrigin() = runTest {
    val other = store.save("https://shop.example:8443", "x".toByteArray(), "y".toByteArray())!!
    assertEquals(Refusal.NoSavedSignIn, (release(savedId = other.id) as Outcome.Refused).why)
    assertEquals(0, touches)
  }

  @Test fun noTouchOpensNothing() = runTest {
    assertTrue(runCatching { release(sign = noTouch) }.isFailure)
    assertEquals(1, touches)
    assertEquals(0, cipher.decrypts)
  }

  @Test fun aStoreThatWontOpenAfterTheTouchSignsNothing() = runTest {
    cipher.locked = true
    var signed = false
    val out = release(sign = { built -> touches++; val b = built(); signed = true; der(phone, b) })
    assertEquals(Refusal.Closed(SavedSignIns.Closed.LOCKED), (out as Outcome.Refused).why)
    assertFalse(signed)
  }

  @Test fun eachReleaseHasItsOwnNonceAndSeals() = runTest {
    val a = (release(nonce = "n_1") as Outcome.Done).release
    val b = (release(nonce = "n_2") as Outcome.Done).release
    assertEquals(2, cipher.decrypts)
    assertTrue(a.seals.intersect(b.seals.toSet()).isEmpty())
  }

  /** Step 4's pins, in the source: the unlock is made only in the touch's success, with no wait, and never kept. */
  @Test fun theUnlockIsMadeOnlyInTheTouchsSuccessForThisRelease() {
    val main = File("src/main/kotlin").walkTopDown().filter { it.isFile && it.extension == "kt" }.toList()
    val makers = main.filter { it.name != "SavedSignIns.kt" && it.readText().contains("ApprovalUnlock(") }
    assertEquals(listOf("SealedFillV2.kt"), makers.map { it.name })
    val text = File("src/main/kotlin/bot/tafs/app/kiff/SealedFillV2.kt").readText()
    assertEquals(1, Regex("ApprovalUnlock[(]").findAll(text).count())
    // Made inside the signer's `built`, a plain function the signer calls right after the touch: no suspension can come between.
    val inside = text.substringAfter("sign {").substringBefore("SealedReleaseV2.signedBytes(")
    assertTrue(inside.contains("SavedSignIns.ApprovalUnlock(nonce)"))
    assertTrue(inside.indexOf("ApprovalUnlock(nonce)") < inside.indexOf("store.open("))
    assertTrue("the built lambda is not suspending", text.contains("sign: suspend (built: () -> ByteArray) -> String"))
    // Never kept: no property holds an unlock anywhere in the app.
    for (f in main) assertFalse(f.name, Regex("va[lr] \\w+\\s*:\\s*SavedSignIns\\.ApprovalUnlock|va[lr] \\w+\\s*:\\s*ApprovalUnlock").containsMatchIn(f.readText()))
    // The opened values are wiped whatever happens after they're opened.
    assertTrue(text.substringAfter("store.open(").contains("} finally {\n          opened.wipe()"))
  }
}
