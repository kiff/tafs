package bot.tafs.app.kiff

import java.security.MessageDigest

/**
 * Pairing a Chrome by QR, the phone's half (docs/chrome.md, "Pairing by QR"; vectors/chrome-qr-pairing.json). The side panel
 * shows a QR holding a lookup and a secret `S`; the phone reads it (or the typed fallback), checks the extension's proof under
 * `S`, claims the lookup on planque with its own key and proof, and shows the match code both screens work out from `S` and
 * both keys. planque never sees `S`, so it can't swap either key without the two codes differing.
 */
object ChromeQrPairing {
  const val QR_PREFIX = "TAFS-PAIR:1:"
  const val QR_LOOKUP_LENGTH = 13
  const val QR_SECRET_LENGTH = 27
  const val TYPED_LOOKUP_LENGTH = 8
  const val TYPED_SECRET_LENGTH = 17
  const val EXTENSION_PROOF_LABEL = "tafs-chrome/qr-ext-proof/v1"
  const val PHONE_PROOF_LABEL = "tafs-chrome/qr-phone-proof/v1"
  const val MATCH_LABEL = "tafs-chrome/match/v1"

  /** The match code's characters: planque's alphabet without S, which reads like 5 (29 in all). */
  val MATCH_ALPHABET: String = ChromePairing.ALPHABET.replace("S", "")
  const val MATCH_LENGTH = 4

  /** A code read from a QR or typed: the lookup to claim and the secret the proofs are made under. */
  data class Code(val lookup: String, val secret: String)

  private val qr = Regex("^TAFS-PAIR:1:([2-9A-HJKMNP-TV-Z]{13})\\.([2-9A-HJKMNP-TV-Z]{27})$")

  /** A QR's text as the camera reads it: our prefix and exact lengths in planque's alphabet, or nothing. A URL is never one. */
  fun readQr(text: String): Code? = qr.matchEntire(text)?.let { Code(it.groupValues[1], it.groupValues[2]) }

  /** The typed fallback ("K7QF-29XM-DPQR-..."), spaces and dashes anywhere, any case; 8 + 17 characters of the alphabet, or nothing. */
  fun readTyped(text: String): Code? {
    val s = text.uppercase().replace(Regex("[\\s-]"), "")
    if (s.length != TYPED_LOOKUP_LENGTH + TYPED_SECRET_LENGTH || s.any { it !in ChromePairing.ALPHABET }) return null
    return Code(s.take(TYPED_LOOKUP_LENGTH), s.drop(TYPED_LOOKUP_LENGTH))
  }

  /**
   * Whether the extension's proof is its own: HMAC(S, ext label, 0, its key's SPKI, lookup, its KIFF offer's text). A key
   * planque swapped in, or a lookup that isn't this QR's, fails.
   */
  fun extensionProofHolds(code: Code, chromeKey: ByteArray, proof: String, kiffOffer: String = ""): Boolean {
    val given = ChromePairing.base64UrlDecoded(proof) ?: return false
    val want = ChromePairing.hmac(code.secret, EXTENSION_PROOF_LABEL, chromeKey + code.lookup.toByteArray() + kiffOffer.toByteArray(Charsets.UTF_8))
    return MessageDigest.isEqual(given, want)
  }

  /** This phone's proof on its claim: HMAC(S, phone label, 0, the phone's key, SHA-256 of the extension's key, lookup). */
  fun phoneProof(code: Code, phoneKey: ByteArray, chromeKey: ByteArray): String =
    ChromePairing.base64Url(ChromePairing.hmac(code.secret, PHONE_PROOF_LABEL, phoneKey + sha256(chromeKey) + code.lookup.toByteArray()))

  /**
   * The code both screens show: HMAC(S, match label, 0, the extension's key, the phone's key, lookup), its first 8 bytes as
   * four big-endian 16-bit numbers, each mod 29, in [MATCH_ALPHABET].
   */
  fun matchCode(code: Code, chromeKey: ByteArray, phoneKey: ByteArray): String {
    val mac = ChromePairing.hmac(code.secret, MATCH_LABEL, chromeKey + phoneKey + code.lookup.toByteArray())
    return String(CharArray(MATCH_LENGTH) { i ->
      val n = ((mac[2 * i].toInt() and 0xff) shl 8) or (mac[2 * i + 1].toInt() and 0xff)
      MATCH_ALPHABET[n % MATCH_ALPHABET.length]
    })
  }

  private fun sha256(data: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(data)
}
