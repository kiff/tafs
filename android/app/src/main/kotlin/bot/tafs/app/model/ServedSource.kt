package bot.tafs.app.model

import java.util.Locale

/**
 * The app's words with tafs cloud's served lines laid over them ([ServedOverlay]): a string whose resource has a served line
 * answers that line, as its resource would be written; every other string, and every plural, is [base]'s own. The lines are
 * the process's, made ready ([prepare]) and shown as a screen is made ([apply]) for the language they're in, and every words source the app installs (at start, each
 * screen, a language pick) is one of these ([over]): a source shows them only when its own lines are in that language
 * ([language]), so a language picked later reads its build's lines until its own pack is read.
 */
class ServedSource(private val base: Res.Source, private val language: () -> String) : Res.Source {
  private val lang: String by lazy(language)

  override fun string(id: Int): String {
    val now = shown
    if (now != null && now.lang == lang) now.byId[id]?.let { return it }
    return base.string(id)
  }

  /** The build's own line for [id], never a served one: what a served line is checked against. */
  fun built(id: Int): String = base.string(id)

  override fun plural(id: Int, count: Int): String = base.plural(id, count)

  override val locale: Locale get() = base.locale

  override fun list(items: List<String>, language: String): String = base.list(items, language)

  override fun ordinal(n: Long, language: String): String = base.ordinal(n, language)

  private class Shown(val lang: String, val byId: Map<Int, String>)

  companion object {
    @Volatile private var shown: Shown? = null
    @Volatile private var ready: Shown? = null

    /** [base] with the served lines over it, in the language its own `words_language` names. */
    fun over(base: Res.Source): ServedSource = ServedSource(base) { base.string(bot.tafs.app.R.string.words_language) }

    /**
     * The served lines for [lang], by their resources' ids, made ready off the main thread: shown from the next [apply], so a
     * screen already shown never changes under the person. An empty map puts every line back to the build's then.
     */
    fun prepare(lang: String, lines: Map<Int, String>) {
      ready = Shown(lang, lines.toMap())
    }

    /** Shows what [prepare] made ready, as a screen is made (MainActivity.onCreate), before it draws. */
    fun apply() {
      ready?.let { shown = it }
    }

    /** [prepare], then [apply]: the lines shown at once. */
    fun show(lang: String, lines: Map<Int, String>) {
      prepare(lang, lines)
      apply()
    }

    /** How many lines are served now, and in which language. */
    val serving: Pair<String, Int>? get() = shown?.let { it.lang to it.byId.size }
  }
}
