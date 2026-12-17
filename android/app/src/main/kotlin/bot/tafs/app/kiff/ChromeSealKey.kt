package bot.tafs.app.kiff

import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject

/**
 * The extension's encryption key, as the phone takes it (docs/chrome.md, "Release v2 and the seal"; vectors/chrome-seal.json
 * `extension_key`): signed by the extension's own signing key under `tafs-chrome/seal-key/v1` ‖ 0x00 ‖ JCS of
 * `{chrome_id, seal_pub, created}`, and checked against the signing key this phone pinned at pairing ([ChromePins]), never a
 * key from planque's record. So neither planque nor KIFF can put a key of its own in its place: one it made has no valid
 * signature. Every check is made before the fingerprint; a key that fails one seals nothing, and the card says why.
 */
object ChromeSealKey {
  const val LABEL = "tafs-chrome/seal-key/v1"

  /** The key as the Chrome's record carries it: `seal_pub` is the 65-byte uncompressed point, base64url; `sig` is r‖s. */
  data class SealKey(val chromeId: String, val sealPub: String, val created: Long, val sig: String)

  enum class Refusal {
    /** No signing key pinned for this Chrome: it was paired before the pin, so it needs one new pairing. */
    NOT_PINNED,

    /** The key is for another Chrome than the record's or the release's. */
    OTHER_CHROME,

    /** Its signature doesn't verify under the pinned signing key. */
    NOT_SIGNED,

    /** It's older than a key this phone has already taken from that Chrome. */
    OLDER,

    /** It isn't a P-256 point. */
    NOT_A_KEY,
  }

  /** The bytes the extension's signing key signs: label ‖ 0x00 ‖ JCS of `{chrome_id, seal_pub, created}`. */
  fun signedBytes(chromeId: String, sealPub: String, created: Long): ByteArray =
    LABEL.toByteArray(Charsets.UTF_8) + byteArrayOf(0) + Jcs.canonical(
      buildJsonObject {
        put("chrome_id", JsonPrimitive(chromeId))
        put("seal_pub", JsonPrimitive(sealPub))
        put("created", JsonPrimitive(created))
      },
    ).toByteArray(Charsets.UTF_8)

  /** The result of [check]: the key's 65 bytes to seal to, or why nothing may be sealed. */
  sealed interface Checked {
    class Taken(val sealPub: ByteArray) : Checked
    data class Refused(val why: Refusal) : Checked
  }

  /**
   * Whether [key] may be sealed to, for the Chrome [recordChromeId] names and the release for [releaseChromeId]: pinned, for
   * that Chrome, signed by the pinned key, no older than the newest taken, and a P-256 point. The caller notes a taken key's
   * `created` ([ChromePins.took]) once it has sealed to it.
   */
  fun check(key: SealKey, pin: ChromePins.Pin?, recordChromeId: String, releaseChromeId: String): Checked {
    if (pin == null) return Checked.Refused(Refusal.NOT_PINNED)
    if (key.chromeId.isEmpty() || key.chromeId != recordChromeId || key.chromeId != releaseChromeId) return Checked.Refused(Refusal.OTHER_CHROME)
    if (!ChromePairing.verifiesRaw(pin.signingKey, signedBytes(key.chromeId, key.sealPub, key.created), key.sig)) return Checked.Refused(Refusal.NOT_SIGNED)
    if (pin.newestCreated != null && key.created < pin.newestCreated) return Checked.Refused(Refusal.OLDER)
    val raw = ChromePairing.base64UrlDecoded(key.sealPub) ?: return Checked.Refused(Refusal.NOT_A_KEY)
    if (ChromeSeal.publicKey(raw) == null) return Checked.Refused(Refusal.NOT_A_KEY)
    return Checked.Taken(raw)
  }
}
