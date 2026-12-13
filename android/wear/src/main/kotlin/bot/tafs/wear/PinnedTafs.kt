package bot.tafs.wear

import android.content.SharedPreferences
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The tafs pinned on this watch, and the ones it called last (design/watch-talk-mockup, frames 0 to 0e; the owner's option B, 13 Dec):
 * Talk first on the watch's first screen. The pins live only on this watch, never on the phone or tafs cloud, and hold taf ids
 * only. They're dropped at sign-out with the rest of what the watch keeps.
 */
internal class PinnedTafs(private val prefs: SharedPreferences) {
  private val _pinned = MutableStateFlow(read(PINNED))
  private val _lately = MutableStateFlow(read(LATELY))

  /** Up to [MAX_PINNED] taf ids, in the order the person pinned them. */
  val pinned: StateFlow<List<String>> = _pinned.asStateFlow()

  /** The last [MAX_LATELY] tafs called from this watch, newest first: shown only while nothing is pinned. */
  val lately: StateFlow<List<String>> = _lately.asStateFlow()

  fun pin(tafId: String) = save(PINNED, _pinned, pinning(_pinned.value, tafId))
  fun unpin(tafId: String) = save(PINNED, _pinned, _pinned.value - tafId)
  fun called(tafId: String) = save(LATELY, _lately, calling(_lately.value, tafId))

  /** Sign-out: nothing of the account stays on the watch. */
  fun clear() {
    prefs.edit().remove(PINNED).remove(LATELY).apply()
    _pinned.value = emptyList()
    _lately.value = emptyList()
  }

  private fun read(key: String): List<String> = prefs.getString(key, null)?.split(SEP)?.filter { it.isNotBlank() }.orEmpty()

  private fun save(key: String, flow: MutableStateFlow<List<String>>, list: List<String>) {
    prefs.edit().putString(key, list.joinToString(SEP)).apply()
    flow.value = list
  }

  companion object {
    const val MAX_PINNED = 4
    const val MAX_LATELY = 2

    /** The app's preferences file the pins and the last calls are kept in. */
    const val PREFS = "pinned_tafs"
    private const val PINNED = "pinned_tafs"
    private const val LATELY = "talked_lately"
    private const val SEP = "\n"

    /** Pinning [tafId]: added last, once; a fifth pin is refused (the list is unchanged), so the person unpins one first. */
    fun pinning(list: List<String>, tafId: String): List<String> =
      if (tafId.isBlank() || tafId in list || list.size >= MAX_PINNED) list else list + tafId

    /** A call to [tafId]: it moves to the front, and only the last [MAX_LATELY] stay. */
    fun calling(list: List<String>, tafId: String): List<String> =
      if (tafId.isBlank()) list else (listOf(tafId) + (list - tafId)).take(MAX_LATELY)

    /**
     * The first screen's Talk rows (frames 0 and 0b): the pinned tafs, in order, that this account still has and that aren't halted;
     * with none pinned, the ones called lately. A pin to a taf that's gone or halted just isn't drawn.
     */
    fun rows(pinned: List<String>, lately: List<String>, tafs: List<bot.tafs.watchlink.TafLine>): Rows {
      val byId = tafs.filter { !it.halted }.associateBy { it.tafId }
      return if (pinned.isNotEmpty()) Rows(pinned.mapNotNull(byId::get), lately = false)
      else Rows(lately.mapNotNull(byId::get), lately = true)
    }
  }

  /** The Talk rows to draw, and whether they're the ones called lately (with the line on how to pin) rather than the pinned. */
  data class Rows(val tafs: List<bot.tafs.watchlink.TafLine>, val lately: Boolean)
}
