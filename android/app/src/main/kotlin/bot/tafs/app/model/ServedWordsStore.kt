package bot.tafs.app.model

import bot.tafs.app.kiff.HttpResponse
import java.io.File
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

/**
 * The phone's copy of tafs cloud's served words for the lines' language ([lang]), and its refresh (app/strings/README.md,
 * "Served words"; docs/android-app.md, "Served words").
 *
 * Each language keeps two files in [dir]: the pack as tafs cloud sent it, with its `ETag`, and the lines that passed this
 * build's checks ([ServedOverlay.lines]: usually a handful, the ones that differ from the build), stamped with [buildId].
 * The second is what a cold start shows before any screen ([quick]), on the main thread: a small read, no parse of the pack.
 * A new build never shows lines checked by another build's: its stamp differs, and the pack is checked again.
 *
 * When the app opens or comes back ([opened]), one at a time per language: the kept pack is checked again only if it changed
 * since this process last did, and tafs cloud is asked with its `ETag` when [due], at most once an hour ([ASK_EVERY_MS]),
 * answered or not. A new pack is kept, checked and made ready ([ServedSource.prepare]), shown from the next screen made,
 * never under one already shown. A 304 and any failure (no network, a refusal, a pack for another language, one that isn't
 * a pack) keep what the phone has; with no copy the build's own lines stand. Words aren't personal: no file names an account.
 */
class ServedWordsStore(
  private val dir: File,
  private val lang: String,
  /** What this build says about its lines, read only when a pack is checked (a cold start's [quick] doesn't). */
  private val build: () -> ServedOverlay.Build,
  /** The build these lines are checked against (its version code): a kept result from any other is checked again. */
  private val buildId: String,
  /** A string resource's id in this build by its name ([ServedOverlay.resourceName]), or 0 when it has none. */
  private val idOf: (String) -> Int,
  /** The build's own text for a string resource ([ServedSource.built]), in [lang]. */
  private val builtText: (Int) -> String,
  private val fetch: suspend (lang: String, etag: String?) -> HttpResponse,
  /** Where the lines to show go, by resource id: made ready for [lang] ([ServedSource.prepare]), shown from the next screen. */
  private val show: (Map<Int, String>) -> Unit = { ServedSource.prepare(lang, it) },
) {
  private val name = "served-words-${lang.replace(Regex("[^A-Za-z0-9-]"), "_")}"
  private val file: File get() = File(dir, "$name.json")
  private val etagFile: File get() = File(dir, "$name.json.etag")
  private val linesFile: File get() = File(dir, "$name.lines.json")

  private val lock = Mutex()
  @Volatile private var askedAt: Long? = null
  @Volatile private var checkedEtag: String? = null

  /**
   * The lines this build already checked for [lang], by resource id, for a cold start to show before any screen: empty when
   * there are none, they were checked by another build, or the file doesn't read. Never reads or checks the pack itself.
   */
  fun quick(): Map<Int, String> {
    val root = runCatching { bot.tafs.app.kiff.KiffClient.json.parseToJsonElement(linesFile.readText()).jsonObject }.getOrNull()
      ?: return emptyMap()
    if ((root["build"] as? JsonPrimitive)?.content != buildId || (root["lang"] as? JsonPrimitive)?.content != lang) return emptyMap()
    val lines = root["lines"] as? JsonObject ?: return emptyMap()
    return lines.mapNotNull { (resource, line) ->
      val text = (line as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return@mapNotNull null
      idOf(resource).takeIf { it != 0 }?.let { it to text }
    }.toMap()
  }

  /** The app opened or came back at [now]: the kept pack checked if it changed, and tafs cloud asked when [due]. */
  suspend fun opened(now: Long = System.currentTimeMillis()) = lock.withLock {
    showKept()
    if (due(now) && refresh(now)) showKept()
  }

  /** Makes the phone's copy ready, if it has one for [lang] that still reads as a pack and changed since it was last checked. */
  fun showKept() {
    val etag = runCatching { etagFile.readText().trim() }.getOrNull()
    if (etag != null && etag == checkedEtag) return
    val body = runCatching { file.readText() }.getOrNull() ?: return
    val pack = ServedOverlay.Pack.parse(body, lang) ?: return
    showPack(pack)
    checkedEtag = etag
  }

  /** Whether to ask tafs cloud at [now] (ms): not yet in this process, or an hour or more since the last ask, answered or not. */
  fun due(now: Long): Boolean = askedAt?.let { now - it !in 0 until ASK_EVERY_MS } ?: true

  /** Asks tafs cloud once at [now]; true when a new pack was kept, to be made ready at the next [showKept]. */
  suspend fun refresh(now: Long = System.currentTimeMillis()): Boolean {
    askedAt = now
    val etag = runCatching { etagFile.readText().trim() }.getOrNull()?.takeIf { it.isNotEmpty() && file.exists() }
    val response = runCatching { fetch(lang, etag) }.getOrNull() ?: return false
    if (response.status != 200) return false
    val body = String(response.body, Charsets.UTF_8)
    val pack = ServedOverlay.Pack.parse(body, lang) ?: return false
    keep(body, header(response, "etag") ?: "\"${pack.version}\"")
    return true
  }

  private fun showPack(pack: ServedOverlay.Pack) {
    val byKey = ServedOverlay.lines(pack, build()) { key -> idOf(ServedOverlay.resourceName(key)).takeIf { it != 0 }?.let(builtText) }
    val byResource = byKey.mapKeys { (key, _) -> ServedOverlay.resourceName(key) }.filterKeys { idOf(it) != 0 }
    runCatching {
      dir.mkdirs()
      write(linesFile, buildJsonObject {
        put("build", buildId)
        put("lang", lang)
        put("version", pack.version)
        put("lines", JsonObject(byResource.mapValues { JsonPrimitive(it.value) }))
      }.toString())
    }
    show(byResource.mapKeys { (resource, _) -> idOf(resource) })
  }

  /** The pack and its `ETag`, each written whole and then moved into place, so a copy is never half a pack. */
  private fun keep(body: String, etag: String) {
    dir.mkdirs()
    write(file, body)
    write(etagFile, etag)
  }

  /** [text] into [to] through a temporary file of its own, so two writers never share one. */
  private fun write(to: File, text: String) {
    val part = File.createTempFile(to.name, ".part", dir)
    try {
      part.writeText(text)
      if (!part.renameTo(to)) {
        to.delete()
        check(part.renameTo(to))
      }
    } finally {
      part.delete()
    }
  }

  private fun header(response: HttpResponse, name: String): String? =
    response.headers.entries.firstOrNull { it.key.equals(name, ignoreCase = true) }?.value?.takeIf { it.isNotBlank() }

  companion object {
    /** The most often tafs cloud is asked, per language: once an hour. */
    const val ASK_EVERY_MS = 60 * 60 * 1000L
  }
}
