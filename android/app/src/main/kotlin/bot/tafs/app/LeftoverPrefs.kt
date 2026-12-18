package bot.tafs.app

/**
 * The phone's own files that no code reads any more, deleted once at start: what a feature that's gone kept on phones that had
 * it. They hold nothing anyone can use (a going-back token expires with its version), so deleting them changes nothing a person
 * sees; it only stops them lingering.
 */
object LeftoverPrefs {
  /** `tafs_go_backs`: the going-back tokens kept for a version Coach installed on its own, gone with that install. */
  val FILES = listOf("tafs_go_backs")

  /** Deletes each of [FILES] that this phone still has. */
  fun clear(context: android.content.Context) {
    for (file in FILES) runCatching { context.deleteSharedPreferences(file) }
  }
}
