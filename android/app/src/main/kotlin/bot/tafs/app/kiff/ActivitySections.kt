package bot.tafs.app.kiff

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * Activity as the record, in sections (the support taf's frames): its cases, and messages from senders the door doesn't
 * know, each a list of rows saying what happened and when, served 20 at a time with its own `next`
 * (`GET /v1/tafs/{id}/activity/sections/{cases | unknown}`). A row has no buttons: it only opens where its item is, a
 * case's thread or the door's page. Runs keep Activity's own entries, filters and cursor.
 */
@Serializable
data class ActivitySection(
  val kind: String,
  /** The section's title in the person's language ("Cases"), tafs cloud's. */
  val title: String = "",
  val entries: List<SectionEntry> = emptyList(),
  /** The cursor for the next 20, while more remain. */
  val next: String? = null,
) {
  companion object {
    /** The sections Activity reads, in the order it draws them. */
    val KINDS = listOf("cases", "unknown")

    /**
     * A section's pages read so far, as one list in their served order: each row once, as its newest read has it (the latest
     * `at`, and on a tie the later page), so a row that moved between two reads isn't drawn twice.
     */
    fun join(pages: List<ActivitySection>): List<SectionEntry> {
      val newest = HashMap<String, Pair<Int, String>>()
      pages.forEachIndexed { p, page ->
        page.entries.forEach { e ->
          val seen = newest[e.id]
          if (seen == null || e.at > seen.second || (e.at == seen.second && p >= seen.first)) newest[e.id] = p to e.at
        }
      }
      val taken = HashSet<String>()
      return pages.flatMapIndexed { p, page -> page.entries.filter { e -> newest[e.id]?.first == p && taken.add(e.id) } }
    }
  }
}

@Serializable
data class SectionEntry(
  val id: String,
  /** `case` or `knock`. */
  val kind: String = "",
  /** tafs cloud's words for the row: a case's handle, else its subject; a knock's line. */
  val title: String = "",
  /** A case's own subject, beside its handle. */
  val subject: String? = null,
  val line: String? = null,
  @SerialName("source_line") val sourceLine: String? = null,
  /** When it last moved and its day's title, by the served date rule. */
  val time: String = "",
  @SerialName("day_title") val dayTitle: String = "",
  val at: String = "",
  val open: SectionOpen? = null,
  /** For a case waiting on the person: where its answer is, in words ("Answer in Refunds's chat"). */
  val link: String? = null,
)

/** Where a row opens: `{screen: "case", taf, case}` or `{screen: "door", taf, door}`. */
@Serializable
data class SectionOpen(val screen: String, val taf: String? = null, val case: String? = null, val door: String? = null)

/** One read of a section: its page; none where tafs cloud serves no sections yet; or the error in the person's words. */
data class SectionRead(val section: ActivitySection? = null, val error: String? = null)
