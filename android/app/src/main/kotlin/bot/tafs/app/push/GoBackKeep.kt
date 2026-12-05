package bot.tafs.app.push

import android.content.SharedPreferences
import java.security.SecureRandom
import java.time.Instant
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlinx.serialization.json.put

/**
 * The ways back this app's own notifications offer (install line B), kept in the app's private preferences under a random key,
 * which is all a Go back button's intent carries. The launcher activity is exported, so any app on the phone can start it with
 * extras of its choosing: a way back is trusted only when it's [take]n by a key [keep] made here, never read from an intent. Kept
 * out of backups and device transfer (res/xml), dropped once taken, once ended, and at sign-out ([clear]).
 */
class GoBackKeep(private val prefs: SharedPreferences, private val now: () -> Instant = Instant::now) {
  /** Keeps [goBack] for its notification's button, and answers the key the button carries. Ended ones go at the same time. */
  fun keep(goBack: Alert.GoBack): String {
    val key = ByteArray(16).also(random::nextBytes).joinToString("") { "%02x".format(it) }
    val edit = prefs.edit()
    for ((old, kept) in prefs.all) if (kept !is String || read(kept)?.until?.isAfter(now()) != true) edit.remove(old)
    edit.putString(key, write(goBack)).apply()
    return key
  }

  /** The way back kept under [key], once: null for a key this app didn't make, one already taken, or one that has ended. */
  fun take(key: String?): Alert.GoBack? {
    if (key == null || !KEY.matches(key)) return null
    val kept = prefs.getString(key, null) ?: return null
    prefs.edit().remove(key).apply()
    return read(kept)?.takeIf { it.until.isAfter(now()) }
  }

  fun clear() {
    prefs.edit().clear().apply()
  }

  private fun write(g: Alert.GoBack): String = buildJsonObject {
    put("taf", g.tafCloudId); put("from", g.from); put("token", g.token); put("until", g.until.toEpochMilli())
    put("label", g.label); put("words", g.words)
  }.toString()

  private fun read(s: String): Alert.GoBack? = runCatching {
    val o: JsonObject = Json.parseToJsonElement(s).jsonObject
    Alert.GoBack(
      o.getValue("taf").jsonPrimitive.content, o.getValue("from").jsonPrimitive.int, o.getValue("token").jsonPrimitive.content,
      Instant.ofEpochMilli(o.getValue("until").jsonPrimitive.long), o.getValue("label").jsonPrimitive.content, o.getValue("words").jsonPrimitive.content,
    )
  }.getOrNull()

  companion object {
    /** The preferences file, excluded from backups beside the session's. */
    const val FILE = "tafs_go_backs"
    private val KEY = Regex("^[0-9a-f]{32}$")
    private val random = SecureRandom()

    fun of(context: android.content.Context) = GoBackKeep(context.getSharedPreferences(FILE, android.content.Context.MODE_PRIVATE))
  }
}
