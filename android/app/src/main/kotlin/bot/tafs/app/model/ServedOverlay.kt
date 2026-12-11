package bot.tafs.app.model

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject

/**
 * tafs cloud's served words (`GET /v1/app/words`, docs/android-app.md, "Served words") laid over this build's own lines: for each served key, the
 * line the app shows in place of its resource, or nothing, and the resource stands. A line is taken only where [ServedWords]
 * says the build's own line allows it, and only for a plain line: a count's plural forms keep the build's, since Android can't
 * list a plural resource's forms to check a served one against. A held key never takes one, by this build's own list
 * (`res/raw/words_values.json`, from `app/strings/held.json` when it was built), whatever the pack says.
 */
object ServedOverlay {
  /**
   * What this build says about its lines: each formatted key's values in its resource's order, the held keys, and every plain
   * line's key ([plain]): the only resources a served line may stand for. A key outside it (the app's name, the lines'
   * language, a library's string) never takes one, whatever its resource name.
   */
  class Build(val values: Map<String, List<String>>, val held: Set<String>, val plain: Set<String>) {
    companion object {
      /** `res/raw/words_values.json`, as app/strings/android.py writes it. */
      fun parse(json: String): Build {
        val root = bot.tafs.app.kiff.KiffClient.json.parseToJsonElement(json).jsonObject
        fun names(field: String) = (root[field] as? kotlinx.serialization.json.JsonArray).orEmpty().map { (it as JsonPrimitive).content }
        val values = (root["values"] as? JsonObject).orEmpty().mapValues { (_, v) ->
          (v as kotlinx.serialization.json.JsonArray).map { (it as JsonPrimitive).content }
        }
        return Build(values, names("held").toSet(), names("plain").toSet())
      }
    }
  }

  /** One language's pack, as tafs cloud answers it: its language, its version (the `ETag`), and its lines by key. */
  class Pack(val lang: String, val version: String, val lines: JsonObject) {
    companion object {
      /** The answer's body, or null when it isn't a pack for [lang]: the build's own lines stand. */
      fun parse(body: String, lang: String): Pack? = runCatching {
        val root = bot.tafs.app.kiff.KiffClient.json.parseToJsonElement(body).jsonObject
        val sent = (root["lang"] as? JsonPrimitive)?.contentOrNull ?: return null
        val version = (root["version"] as? JsonPrimitive)?.contentOrNull ?: return null
        val lines = root["lines"] as? JsonObject ?: return null
        if (!sent.equals(lang, ignoreCase = true) || version.isEmpty()) null else Pack(sent, version, lines)
      }.getOrNull()
    }
  }

  private val PLACEHOLDER = Regex("""\{([a-z][a-z0-9_]*)(?:\|(possessive|this|This))?\}""")
  /** A resource's `%N$s`. */
  private val POSITION = Regex("%(\\d+)\\\$s")

  /** `account.voice.about` → `account_voice_about`: the resource's name, as app/strings/android.py names it. */
  fun resourceName(key: String): String = key.replace('.', '_')

  /**
   * A resource's line as app/strings writes it: each `%N$s` back to the value it stands for (`{name}`, `{name|this}`), and a
   * formatted line's `%%` back to `%`. Null when a position has no value in [values].
   */
  fun asWritten(resource: String, values: List<String>?): String? {
    if (values == null) return resource
    var missing = false
    val named = POSITION.replace(resource) { m ->
      val at = m.groupValues[1].toInt() - 1
      values.getOrNull(at)?.let { "{$it}" } ?: run { missing = true; "" }
    }
    return if (missing) null else named.replace("%%", "%")
  }

  /**
   * A served line as this build's resource writes it: a formatted line's `%` doubled, then each `{name}` as `%N$s` by its place
   * in [values]. Null when a placeholder isn't one of them.
   */
  fun asResource(written: String, values: List<String>?): String? {
    if (values == null) return written
    var missing = false
    val out = PLACEHOLDER.replace(written.replace("%", "%%")) { m ->
      val at = values.indexOf(m.value.removePrefix("{").removeSuffix("}"))
      if (at < 0) { missing = true; "" } else "%${at + 1}\$s"
    }
    return if (missing) null else out
  }

  /**
   * The lines to show, by key, as their resources write them: each served key that is one of this build's plain lines
   * ([Build.plain]; [builtPlain] gives its resource's text, or null when it has none), that isn't held here, and that
   * [ServedWords.usable] takes against the build's own line. Every other key keeps the build's line.
   */
  fun lines(pack: Pack, build: Build, builtPlain: (String) -> String?): Map<String, String> {
    val out = HashMap<String, String>()
    for ((key, sent) in pack.lines) {
      if (key !in build.plain || key in build.held) continue
      val resource = builtPlain(key) ?: continue
      val values = build.values[key]
      val built = asWritten(resource, values) ?: continue
      val served = ServedWords.line(sent) as? ServedWords.Line.Plain ?: continue
      if (!ServedWords.usable(ServedWords.Line.Plain(built), served, held = false)) continue
      if (served.text == built) continue
      out[key] = asResource(served.text, values) ?: continue
    }
    return out
  }
}
