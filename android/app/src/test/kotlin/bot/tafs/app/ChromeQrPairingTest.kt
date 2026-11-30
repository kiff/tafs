package bot.tafs.app

import bot.tafs.app.kiff.ChromePairing
import bot.tafs.app.kiff.ChromeQrPairing
import bot.tafs.app.kiff.KiffClient
import java.io.File
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The phone's half of pairing a Chrome by QR, held to the shared vector (vectors/chrome-qr-pairing.json, written apart in Python
 * and pinned by the extension's own test): the same QR and keys give the same proofs and match code here.
 */
class ChromeQrPairingTest {
  private val qrVector: JsonObject = KiffClient.json.parseToJsonElement(File("../../vectors/chrome-qr-pairing.json").readText()).jsonObject
  private val keys: JsonObject = KiffClient.json.parseToJsonElement(File("../../vectors/chrome-pairing.json").readText()).jsonObject
  private fun s(o: JsonObject, k: String) = o[k]!!.jsonPrimitive.content
  private val chromeKey = ChromePairing.base64UrlDecoded(s(keys, "chrome_key"))!!
  private val phoneKey = ChromePairing.base64UrlDecoded(s(keys, "phone_key"))!!
  private val offer = s(keys, "kiff_offer")

  @Test fun theAlphabetsAreTheVectors() {
    assertEquals(s(qrVector, "alphabet"), ChromePairing.ALPHABET)
    assertEquals(s(qrVector, "match_alphabet"), ChromeQrPairing.MATCH_ALPHABET)
  }

  @Test fun aQrReadsAndItsProofsAndMatchCodeAreTheVectors() {
    val v = qrVector["qr"]!!.jsonObject
    val code = ChromeQrPairing.readQr(s(v, "text"))!!
    assertEquals(ChromeQrPairing.Code(s(v, "lookup"), s(v, "secret")), code)
    assertTrue(ChromeQrPairing.extensionProofHolds(code, chromeKey, s(v, "extension_proof")))
    assertTrue(ChromeQrPairing.extensionProofHolds(code, chromeKey, s(v, "extension_proof_with_kiff_offer"), offer))
    assertEquals(s(v, "phone_proof"), ChromeQrPairing.phoneProof(code, phoneKey, chromeKey))
    assertEquals(s(v, "match_code"), ChromeQrPairing.matchCode(code, chromeKey, phoneKey))
  }

  @Test fun theTypedFallbackReadsAndItsProofsAreTheVectors() {
    val v = qrVector["typed"]!!.jsonObject
    val code = ChromeQrPairing.readTyped(s(v, "text"))!!
    assertEquals(ChromeQrPairing.Code(s(v, "lookup"), s(v, "secret")), code)
    assertEquals("any case, spaces for dashes", code, ChromeQrPairing.readTyped(s(v, "text").lowercase().replace("-", " ")))
    assertTrue(ChromeQrPairing.extensionProofHolds(code, chromeKey, s(v, "extension_proof")))
    assertTrue(ChromeQrPairing.extensionProofHolds(code, chromeKey, s(v, "extension_proof_with_kiff_offer"), offer))
    assertEquals(s(v, "phone_proof"), ChromeQrPairing.phoneProof(code, phoneKey, chromeKey))
    assertEquals(s(v, "match_code"), ChromeQrPairing.matchCode(code, chromeKey, phoneKey))
  }

  @Test fun anythingElseIsNoCodeAndAWrongProofFails() {
    val v = qrVector["qr"]!!.jsonObject
    val text = s(v, "text")
    assertNull("a URL", ChromeQrPairing.readQr("https://evil.example/?q=$text"))
    assertNull("another version", ChromeQrPairing.readQr(text.replace("TAFS-PAIR:1:", "TAFS-PAIR:2:")))
    assertNull("a character outside the alphabet", ChromeQrPairing.readQr(text.dropLast(1) + "1"))
    assertNull("too short", ChromeQrPairing.readQr(text.dropLast(1)))
    assertNull("lower case", ChromeQrPairing.readQr(text.lowercase()))
    assertNull("typed, too short", ChromeQrPairing.readTyped("K7QF-29XM-DPQR"))
    val code = ChromeQrPairing.readQr(text)!!
    assertFalse("another lookup", ChromeQrPairing.extensionProofHolds(code.copy(lookup = "K7QF29XMDPQRV"), chromeKey, s(v, "extension_proof")))
    assertFalse("another key", ChromeQrPairing.extensionProofHolds(code, phoneKey, s(v, "extension_proof")))
    assertFalse("not base64url", ChromeQrPairing.extensionProofHolds(code, chromeKey, "not a proof!"))
  }
}
