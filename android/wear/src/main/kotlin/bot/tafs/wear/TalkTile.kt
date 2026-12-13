package bot.tafs.wear

/**
 * The Talk tile's names (docs/watch-wear.md, design/watch-talk-mockup): up to four tafs, the pinned ones or the ones called lately,
 * each its id and name and nothing else: no time, no call, no Inbox. Kept encrypted ([EncryptedTalkTileStore]), written only while
 * the watch has a screen lock and is unlocked, and cleared on lock, with no screen lock, and at sign-out. As the tile's count.
 */
class TalkTileNames(private val store: Store) {
  /** Where the names are kept: the watch's encrypted file, or a list in a test. */
  interface Store {
    fun read(): List<Named>?
    fun write(names: List<Named>)
    fun clear()
  }

  data class Named(val tafId: String, val name: String)

  /** What the first screen's Talk rows show now: kept for the tile only with a screen lock and unlocked; otherwise nothing is kept. */
  fun saw(rows: List<bot.tafs.watchlink.TafLine>, unlocked: Boolean) {
    if (!unlocked) return store.clear()
    store.write(rows.take(MAX).map { Named(it.tafId, it.name) })
  }

  fun signedOut() = store.clear()

  /** The names the tile may draw now: only while unlocked; locked, or with no screen lock, none, and they're forgotten. */
  fun shown(unlocked: Boolean): List<Named> {
    if (!unlocked) {
      store.clear()
      return emptyList()
    }
    return store.read().orEmpty().take(MAX)
  }

  companion object {
    const val MAX = 4
  }
}

/**
 * [TalkTileNames.Store] in the app's private files (`watch-talk-tile.bin`), encrypted at rest as the count and the Inbox are
 * ([KeystoreCacheStore]: AES-GCM under the watch's Keystore key, bound to its screen lock). What won't decrypt reads as nothing and
 * is cleared.
 */
class EncryptedTalkTileStore(private val text: EncryptedText) : TalkTileNames.Store {
  override fun read(): List<TalkTileNames.Named>? = runCatching {
    val a = org.json.JSONArray(text.read() ?: return null)
    (0 until a.length()).map { a.getJSONObject(it).let { o -> TalkTileNames.Named(o.getString(ID), o.getString(NAME)) } }
  }.getOrElse {
    text.clear()
    null
  }

  override fun write(names: List<TalkTileNames.Named>) {
    text.write(org.json.JSONArray(names.map { org.json.JSONObject().put(ID, it.tafId).put(NAME, it.name) }).toString())
  }

  override fun clear() = text.clear()

  companion object {
    private const val ID = "id"
    private const val NAME = "name"

    fun of(context: android.content.Context): EncryptedTalkTileStore =
      EncryptedTalkTileStore(EncryptedText(KeystoreCacheStore(context, "watch-talk-tile.bin")))
  }
}

/** The Talk tile's rules apart from Android, for its tests. */
object TalkTile {
  /**
   * How long the names stay drawn after the tile is drawn: the system's own renderer ends the named entry then, even if Android
   * has ended the app, and the name-free one takes over. Long enough for a glance and a tap.
   */
  const val NAMES_WINDOW_MS = 15 * 60 * 1000L

  /** One entry of the tile's timeline: what it draws, and when the system stops drawing it (null: never, the default). */
  data class Entry(val names: List<TalkTileNames.Named>, val endsAt: Long?)

  /**
   * The tile's timeline: with names, the named entry ending [NAMES_WINDOW_MS] after [now], then the name-free default; with none,
   * the default alone.
   */
  fun timeline(names: List<TalkTileNames.Named>, now: Long): List<Entry> =
    if (names.isEmpty()) listOf(Entry(emptyList(), null)) else listOf(Entry(names, now + NAMES_WINDOW_MS), Entry(emptyList(), null))

  /** A tile's tap may start [tafId]'s call only while unlocked, for a taf still in this account's list and not halted. */
  fun mayCall(tafId: String, tafs: List<bot.tafs.watchlink.TafLine>, unlocked: Boolean): Boolean =
    unlocked && tafs.any { it.tafId == tafId && !it.halted }
}
