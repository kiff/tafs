package bot.tafs.app.kiff

import android.content.SharedPreferences
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long

/**
 * The signing key of each Chrome this phone paired, pinned at the pairing (docs/chrome.md, "Release v2 and the seal"):
 * the key the extension proved with the typed code, kept under the `chrome_id` planque answered the confirm with. The
 * phone takes an extension's encryption key only under this key's signature ([ChromeSealKey]), never a key from planque's
 * record. A Chrome paired before the pin has none, so nothing is sealed to it until it's paired again.
 *
 * Kept on this phone only: its file is out of cloud backup and device transfer (res/xml), so a new phone pairs again.
 */
interface ChromePins {
  /** A pinned key: the extension's signing key (SPKI DER), and the newest seal key `created` this phone has taken from it. */
  data class Pin(val signingKey: ByteArray, val newestCreated: Long?) {
    override fun equals(other: Any?): Boolean = other is Pin && signingKey.contentEquals(other.signingKey) && newestCreated == other.newestCreated
    override fun hashCode(): Int = signingKey.contentHashCode() * 31 + (newestCreated?.hashCode() ?: 0)
  }

  /** Pins [signingKey] for [chromeId], replacing what was pinned for it (a new pairing starts over). */
  fun pin(chromeId: String, signingKey: ByteArray)

  fun pinned(chromeId: String): Pin?

  /** Notes that a seal key made at [created] was taken for [chromeId], so an older one is refused from now on. */
  fun took(chromeId: String, created: Long)

  /** Forgets [chromeId]'s pin, once it's unpaired. */
  fun forget(chromeId: String)

  /** For tests and the sample: kept in memory only. */
  class InMemory : ChromePins {
    private val pins = mutableMapOf<String, Pin>()
    override fun pin(chromeId: String, signingKey: ByteArray) {
      if (chromeId.isNotEmpty() && signingKey.isNotEmpty()) pins[chromeId] = Pin(signingKey.copyOf(), null)
    }
    override fun pinned(chromeId: String): Pin? = pins[chromeId]
    override fun took(chromeId: String, created: Long) {
      pins[chromeId]?.let { p -> pins[chromeId] = p.copy(newestCreated = maxOf(created, p.newestCreated ?: created)) }
    }
    override fun forget(chromeId: String) { pins.remove(chromeId) }
  }

  /** In the app's own preferences file [FILE], which the backup rules leave out. */
  class Kept(private val prefs: SharedPreferences) : ChromePins {
    override fun pin(chromeId: String, signingKey: ByteArray) {
      if (chromeId.isEmpty() || signingKey.isEmpty()) return
      prefs.edit().putString(chromeId, write(Pin(signingKey, null))).commit()
    }

    override fun pinned(chromeId: String): Pin? = prefs.getString(chromeId, null)?.let(::read)

    override fun took(chromeId: String, created: Long) {
      val p = pinned(chromeId) ?: return
      prefs.edit().putString(chromeId, write(p.copy(newestCreated = maxOf(created, p.newestCreated ?: created)))).commit()
    }

    override fun forget(chromeId: String) { prefs.edit().remove(chromeId).commit() }

    private fun write(p: Pin): String = buildJsonObject {
      put("key", JsonPrimitive(ChromePairing.base64Url(p.signingKey)))
      p.newestCreated?.let { put("newest_created", JsonPrimitive(it)) }
    }.toString()

    private fun read(s: String): Pin? = runCatching {
      val o = Json.parseToJsonElement(s).jsonObject
      val key = ChromePairing.base64UrlDecoded(o.getValue("key").jsonPrimitive.content) ?: return null
      Pin(key, o["newest_created"]?.jsonPrimitive?.long)
    }.getOrNull()
  }

  companion object {
    /** The preferences file, excluded from backups and device transfer beside the session's. */
    const val FILE = "tafs_chrome_pins"

    fun of(context: android.content.Context): ChromePins = Kept(context.getSharedPreferences(FILE, android.content.Context.MODE_PRIVATE))
  }
}
