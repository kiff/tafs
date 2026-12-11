package bot.tafs.app.model

import java.util.Locale

/**
 * The app's words with tafs cloud's served lines laid over them ([ServedOverlay]): a string whose resource has a served line
 * answers that line, as its resource would be written; every other string, and every plural, is [base]'s own. The lines are
 * the process's, made ready per language ([prepare]) and shown as a screen is made ([apply]), and every words source the
 * app installs (at start, each screen, a language pick) is one of these ([over]): a source shows them only when its own
 * lines are in that language ([language]), so a language picked later reads its build's lines until its own are ready.
 */
class ServedSource(private val base: Res.Source, private val language: () -> String) : Res.Source {
  private val lang: String by lazy(language)

  /** The language this source's own lines are in: the one a screen made with it shows served lines for ([apply]). */
  val lines: String get() = lang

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
    private val ready = java.util.concurrent.ConcurrentHashMap<String, Shown>()

    /** [base] with the served lines over it, in the language its own `words_language` names. */
    fun over(base: Res.Source): ServedSource = ServedSource(base) { base.string(bot.tafs.app.R.string.words_language) }

    /**
     * The served lines for [lang], by their resources' ids, made ready off the main thread: shown from the next [apply], so a
     * screen already shown never changes under the person. An empty map puts every line back to the build's then.
     */
    fun prepare(lang: String, lines: Map<Int, String>) {
      ready[lang] = Shown(lang, lines.toMap())
    }

    /**
     * Shows what [prepare] made ready for [lang], the language of the screen being made (MainActivity.onCreate), before it
     * draws. Each language has its own: a late result for a language left behind never takes another's place.
     */
    fun apply(lang: String) {
      ready[lang]?.let { shown = it }
    }

    /** [prepare], then [apply]: the lines shown at once. */
    fun show(lang: String, lines: Map<Int, String>) {
      prepare(lang, lines)
      apply(lang)
    }

    /** How many lines are served now, and in which language. */
    val serving: Pair<String, Int>? get() = shown?.let { it.lang to it.byId.size }
  }
}
