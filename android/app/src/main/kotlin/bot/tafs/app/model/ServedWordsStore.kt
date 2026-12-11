package bot.tafs.app.model

import bot.tafs.app.kiff.HttpResponse
import java.io.File

/**
 * The phone's copy of tafs cloud's served words for the lines' language ([lang]), and its refresh (design/app-content-served.md,
 * Words): when the app opens or comes back, the kept copy is made ready ([showKept], through [ServedOverlay] to [ServedSource.prepare]),
 * then tafs cloud is asked with its `ETag` when [due], at most once an hour ([ASK_EVERY_MS]). A new pack is checked and kept
 * ([refresh]), and shown from the next screen made, never under one already shown. An unchanged one (304) and any
 * failure (no network, a refusal, a pack for another language, one that isn't a pack) keep what the phone has, and the
 * next ask waits its hour; with no copy the build's own lines stand. Each language has its own file in [dir], so a language
 * picked later never shows another's lines. Words aren't personal: the copy names no account.
 */
class ServedWordsStore(
  private val dir: File,
  private val lang: String,
  private val build: ServedOverlay.Build,
  /** A string resource's id in this build by its name ([ServedOverlay.resourceName]), or 0 when it has none. */
  private val idOf: (String) -> Int,
  /** The build's own text for a string resource ([ServedSource.built]), in [lang]. */
  private val builtText: (Int) -> String,
  private val fetch: suspend (lang: String, etag: String?) -> HttpResponse,
  /** Where the lines to show go, by resource id: made ready for [lang] ([ServedSource.prepare]), shown from the next screen. */
  private val show: (Map<Int, String>) -> Unit = { ServedSource.prepare(lang, it) },
) {
  private val file: File get() = File(dir, "served-words-${lang.replace(Regex("[^A-Za-z0-9-]"), "_")}.json")
  private val etagFile: File get() = File(dir, file.name + ".etag")

  /** Shows the phone's copy, if it has one for [lang] that still reads as a pack. */
  fun showKept() {
    val body = runCatching { file.readText() }.getOrNull() ?: return
    val pack = ServedOverlay.Pack.parse(body, lang) ?: return
    showPack(pack)
  }

  @Volatile private var askedAt: Long? = null

  /** Whether to ask tafs cloud at [now] (ms): not yet in this process, or an hour or more since the last ask, answered or not. */
  fun due(now: Long): Boolean = askedAt?.let { now - it !in 0 until ASK_EVERY_MS } ?: true

  /** Asks tafs cloud once at [now]; true when a new pack was kept, to be shown at the next [showKept]. */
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
    val byKey = ServedOverlay.lines(pack, build) { key -> idOf(ServedOverlay.resourceName(key)).takeIf { it != 0 }?.let(builtText) }
    show(byKey.mapNotNull { (key, line) -> idOf(ServedOverlay.resourceName(key)).takeIf { it != 0 }?.let { it to line } }.toMap())
  }

  /** The pack and its `ETag`, each written whole and then moved into place, so a copy is never half a pack. */
  private fun keep(body: String, etag: String) {
    dir.mkdirs()
    write(file, body)
    write(etagFile, etag)
  }

  private fun write(to: File, text: String) {
    val part = File(dir, to.name + ".part")
    part.writeText(text)
    if (!part.renameTo(to)) {
      to.delete()
      part.renameTo(to)
    }
  }

  private fun header(response: HttpResponse, name: String): String? =
    response.headers.entries.firstOrNull { it.key.equals(name, ignoreCase = true) }?.value?.takeIf { it.isNotBlank() }

  companion object {
    /** The most often tafs cloud is asked, per language: once an hour (design/app-content-served.md, Words). */
    const val ASK_EVERY_MS = 60 * 60 * 1000L
  }
}
