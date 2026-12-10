package bot.tafs.app

import bot.tafs.app.kiff.ChromePairing
import bot.tafs.app.kiff.ChromePins
import bot.tafs.app.kiff.ChromeSealKey
import bot.tafs.app.kiff.ChromeSealKey.Checked
import bot.tafs.app.kiff.ChromeSealKey.Refusal
import bot.tafs.app.kiff.KiffClient
import java.io.File
import java.security.KeyPairGenerator
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The extension's encryption key, taken only under the signing key pinned at pairing (docs/chrome.md, "Release v2 and the seal"),
 * against the shared vectors (vectors/chrome-seal.json `extension_key`) the extension signs with.
 */
class ChromeSealKeyTest {
  private val v = KiffClient.json.parseToJsonElement(File("../../vectors/chrome-seal.json").readText()).jsonObject["extension_key"]!!.jsonObject
  private fun s(o: JsonObject, k: String) = o[k]!!.jsonPrimitive.content
  private val body = v["signed_body"]!!.jsonObject
  private val chromeId = s(body, "chrome_id")
  private val signingKey = ChromePairing.base64UrlDecoded(s(v, "signing_key_spki"))!!
  private val key = ChromeSealKey.SealKey(chromeId, s(body, "seal_pub"), body["created"]!!.jsonPrimitive.long, s(v, "sig"))
  private fun pin(newest: Long? = null) = ChromePins.Pin(signingKey, newest)

  @Test fun theSignedBytesAreTheVectorsByteForByte() {
    assertEquals(ChromeSealKey.LABEL, s(v, "label"))
    assertArrayEquals(ChromePairing.base64UrlDecoded(s(v, "signed_bytes")), ChromeSealKey.signedBytes(key.chromeId, key.sealPub, key.created))
  }

  @Test fun theVectorsKeyIsTakenUnderItsPinnedSigningKey() {
    val taken = ChromeSealKey.check(key, pin(), chromeId, chromeId)
    assertTrue(taken is Checked.Taken)
    assertArrayEquals(ChromePairing.base64UrlDecoded(s(v, "seal_pub")), (taken as Checked.Taken).sealPub)
    assertEquals(65, taken.sealPub.size)
  }

  @Test fun aChromePairedBeforeThePinSealsNothing() =
    assertEquals(Checked.Refused(Refusal.NOT_PINNED), ChromeSealKey.check(key, null, chromeId, chromeId))

  @Test fun theVectorsMustNotSealCasesAreRefused() {
    for (bad in v["must_not_seal"]!!.jsonArray.map { it.jsonObject }) {
      val b = bad["signed_body"]!!.jsonObject
      val other = ChromeSealKey.SealKey(s(b, "chrome_id"), s(b, "seal_pub"), b["created"]!!.jsonPrimitive.long, s(bad, "sig"))
      // Named for another Chrome than the record's: refused before the signature is read.
      assertEquals(s(bad, "name"), Checked.Refused(Refusal.OTHER_CHROME), ChromeSealKey.check(other, pin(), chromeId, chromeId))
      // And where the record says that other Chrome, its signature (made over the first) fails.
      assertEquals(s(bad, "name"), Checked.Refused(Refusal.NOT_SIGNED), ChromeSealKey.check(other, pin(), other.chromeId, other.chromeId))
    }
  }

  @Test fun aKeyForAnotherChromeThanTheReleasesIsRefused() =
    assertEquals(Checked.Refused(Refusal.OTHER_CHROME), ChromeSealKey.check(key, pin(), chromeId, "chr_other"))

  @Test fun aKeySignedByAnyOtherKeyIsRefused() {
    // A key planque or KIFF made, signed with its own key: the phone's pin is the extension's, so it doesn't verify.
    val forger = ec()
    val forged = key.copy(sig = sign(forger.private, ChromeSealKey.signedBytes(key.chromeId, key.sealPub, key.created)))
    assertEquals(Checked.Refused(Refusal.NOT_SIGNED), ChromeSealKey.check(forged, pin(), chromeId, chromeId))
    // The same key pinned instead takes it: the refusal was the pin, not the signature's form.
    assertTrue(ChromeSealKey.check(forged, ChromePins.Pin(forger.public.encoded, null), chromeId, chromeId) is Checked.Taken)
    // Any change to what was signed fails too.
    assertEquals(Checked.Refused(Refusal.NOT_SIGNED), ChromeSealKey.check(key.copy(created = key.created + 1), pin(), chromeId, chromeId))
  }

  @Test fun aKeyOlderThanOneTakenIsRefused() {
    assertEquals(Checked.Refused(Refusal.OLDER), ChromeSealKey.check(key, pin(newest = key.created + 1), chromeId, chromeId))
    assertTrue(ChromeSealKey.check(key, pin(newest = key.created), chromeId, chromeId) is Checked.Taken)
  }

  @Test fun aSignedKeyThatIsntAP256PointIsRefused() {
    val signer = ec()
    val notOnCurve = ChromePairing.base64Url(byteArrayOf(4) + ByteArray(64) { 1 })
    val k = ChromeSealKey.SealKey(chromeId, notOnCurve, 1L, sign(signer.private, ChromeSealKey.signedBytes(chromeId, notOnCurve, 1L)))
    assertEquals(Checked.Refused(Refusal.NOT_A_KEY), ChromeSealKey.check(k, ChromePins.Pin(signer.public.encoded, null), chromeId, chromeId))
  }

  @Test fun thePinsKeepTheNewestTakenAndForget() {
    val pins = ChromePins.InMemory()
    pins.pin(chromeId, signingKey)
    pins.took(chromeId, 20)
    pins.took(chromeId, 10)
    assertEquals(20L, pins.pinned(chromeId)!!.newestCreated)
    // A new pairing starts over.
    pins.pin(chromeId, signingKey)
    assertEquals(null, pins.pinned(chromeId)!!.newestCreated)
    pins.forget(chromeId)
    assertEquals(null, pins.pinned(chromeId))
  }

  private fun ec() = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()

  private fun sign(key: java.security.PrivateKey, bytes: ByteArray): String =
    ChromePairing.base64Url(Signature.getInstance("SHA256withECDSAinP1363Format").run { initSign(key); update(bytes); sign() })
}
