package bot.tafs.app.model

import bot.tafs.app.kiff.DraftCard

/** A tool's kind as KIFF ranks them (kiff/cloud mandate/kind.go), least strict first. */
enum class ToolKind(val wire: String) {
  read("read"), write("write"), irreversible("irreversible"), delete("delete"), money("money");

  companion object {
    fun of(wire: String?): ToolKind? = entries.firstOrNull { it.wire == wire }
  }
}

/**
 * One tool of a drafted Card, by the kind it signs (design/coach-tool-kinds.md §2): the grant's own kind, else the tool's class;
 * how sure KIFF is of it; and the kinds the person may pick, from KIFF's `kind_floor` up. As the iPhone's `ToolKindRow`.
 */
data class ToolKindRow(
  val action: String,
  val title: String,
  val kind: ToolKind,
  val toolClass: ToolKind,
  val sureness: Sureness,
  val choices: List<ToolKind>,
  /** KIFF says it doesn't know what the tool does (`kind_unknown`). */
  val unknown: Boolean = false,
) {
  /**
   * Known only when KIFF says review covers the tool (`kind_known`); guessed when its floor is below its class (KIFF guessed from
   * the name and lets the person lower it); else unmarked: a floor at the class alone doesn't say anything was reviewed.
   */
  enum class Sureness { known, guessed, unmarked }

  /** KIFF doesn't know the tool and its app marks it read-only (`kind_floor: read`): the person may say it only reads. */
  val readFloor: Boolean get() = choices.firstOrNull() == ToolKind.read && toolClass > ToolKind.read

  /** "not known" is drawn wherever KIFF says so; the "{app} marks it as read-only" line only on a read floor. */
  val notKnown: Boolean get() = unknown
}

/**
 * The person's picks on the change sheet, by draft, and how to make one. Kept by the model, so the setup approval's confirm can
 * carry them. [ON] is the sheet's switch: on since KIFF's setup confirm takes the person's kinds and holds them to the lines they
 * read (design/coach-tool-kinds.md §4); turned off, the approval shows the kinds and offers no pick.
 */
data class KindPicking(
  val picks: Map<String, Map<String, ToolKind>> = emptyMap(),
  /** The draft read with each key's picks written in, and the picks it was read for: KIFF's "You said…" lines come from it. */
  val previews: Map<String, Pair<Map<String, ToolKind>, bot.tafs.app.kiff.AgentDraft>> = emptyMap(),
  val pick: (draft: String, rows: List<ToolKindRow>, action: String, kind: ToolKind) -> Unit = { _, _, _, _ -> },
  /** Setup's read Card for each connection's re-ask of its reads, by grant, as KIFF previews it with no pick. */
  val reasks: Map<String, bot.tafs.app.kiff.AgentDraft> = emptyMap(),
  /** Reads [reasks] for a grant's re-ask. */
  val loadReask: (grant: String) -> Unit = {},
) {
  companion object {
    const val ON = true
  }
}

/**
 * What a taf may do, by kind: each tool of the drafted Cards, grouped. Never worked out from names here: KIFF serves the class and
 * the floor, and checks them again at issue and on every call. As the iPhone's `ToolKinds`.
 */
object ToolKinds {
  /** The key a draft's picks are kept by: its id and version, so a changed Card asks again. */
  fun pickKey(draft: bot.tafs.app.kiff.AgentDraft): String = draft.id + "@" + draft.version

  /** Every grant KIFF shows a class for, in the drafted Cards' order, each action once. A grant with no class isn't drawn. */
  fun rows(cards: List<DraftCard>): List<ToolKindRow> {
    val seen = mutableSetOf<String>()
    val rows = mutableListOf<ToolKindRow>()
    for (card in cards) for (g in card.grants.orEmpty()) {
      val cls = ToolKind.of(g.toolClass) ?: continue
      if (!seen.add(g.action)) continue
      val floor = ToolKind.of(g.kindFloor) ?: cls
      // A signed kind below KIFF's floor is one KIFF refuses: drawn at the class instead.
      val kind = ToolKind.of(g.kind)?.takeIf { it >= floor } ?: cls
      val sureness = when {
        g.kindKnown -> ToolKindRow.Sureness.known
        floor < cls -> ToolKindRow.Sureness.guessed
        else -> ToolKindRow.Sureness.unmarked
      }
      rows += ToolKindRow(g.action, g.title?.takeIf { it.isNotBlank() } ?: g.action, kind, cls, sureness, choices(floor, cls), g.kindUnknown)
    }
    return rows
  }

  /**
   * From the floor up to delete; money stays money. A read floor (a tool KIFF doesn't know that its app marks read-only) offers
   * "it only reads" or the tool's own class and stricter, never a change in between: KIFF refuses `write` there (`kindBelowFloor`).
   */
  fun choices(floor: ToolKind, toolClass: ToolKind): List<ToolKind> = when {
    toolClass == ToolKind.money || floor == ToolKind.money -> listOf(ToolKind.money)
    floor == ToolKind.read && toolClass > ToolKind.read -> listOf(ToolKind.read) + ToolKind.entries.filter { it >= toolClass && it <= ToolKind.delete }
    else -> ToolKind.entries.filter { it >= floor && it <= ToolKind.delete }
  }

  /**
   * The person's picks after picking [kind] for [action] on the change sheet (design/coach-tool-kinds.md §3): only a kind the row
   * offers ([ToolKindRow.choices]); picking the drafted kind again takes the pick back. Null when the row doesn't offer it, or
   * there's no such row: nothing changes, and nothing is ever picked for a tool KIFF didn't class.
   */
  fun pick(rows: List<ToolKindRow>, picks: Map<String, ToolKind>, action: String, kind: ToolKind): Map<String, ToolKind>? {
    val row = rows.firstOrNull { it.action == action } ?: return null
    if (kind !in row.choices) return null
    return if (kind == row.kind) picks - action else picks + (action to kind)
  }

  /** The rows with each picked kind in place of the drafted one (what the confirm would carry); the screen still groups by the drafted kind. */
  fun withPicks(rows: List<ToolKindRow>, picks: Map<String, ToolKind>): List<ToolKindRow> =
    rows.map { r -> picks[r.action]?.takeIf { it in r.choices }?.let { r.copy(kind = it) } ?: r }

  /**
   * The picks that lower a kind below what Coach drafted: each one is said on its own line before the fingerprint, and goes to KIFF
   * signed as the person's (`kind_from: person`). A stricter pick lowers nothing.
   */
  fun lowered(rows: List<ToolKindRow>, picks: Map<String, ToolKind>): List<Pair<ToolKindRow, ToolKind>> =
    rows.mapNotNull { r -> picks[r.action]?.takeIf { it in r.choices && it < r.kind }?.let { r to it } }

  /** The rows by kind, reads first and money last, each kind once, only those with rows. */
  fun groups(rows: List<ToolKindRow>): List<Pair<ToolKind, List<ToolKindRow>>> =
    ToolKind.entries.mapNotNull { k -> rows.filter { it.kind == k }.takeIf { it.isNotEmpty() }?.let { k to it } }

  /** A kind's name on the screen. */
  fun name(kind: ToolKind): String = when (kind) {
    ToolKind.read -> Words.MayDo.Kind.read
    ToolKind.write -> Words.MayDo.Kind.change
    ToolKind.irreversible -> Words.MayDo.Kind.irreversible
    ToolKind.delete -> Words.MayDo.Kind.delete
    ToolKind.money -> Words.MayDo.Category.money
  }

  /** How a kind runs, as the Card's rules have it. */
  fun rule(kind: ToolKind): String = when (kind) {
    ToolKind.read -> Words.MayDo.Kind.readRule
    ToolKind.write -> Words.MayDo.Kind.changeRule
    ToolKind.irreversible -> Words.MayDo.Kind.asksEach
    ToolKind.delete -> Words.MayDo.Kind.closed
    ToolKind.money -> Words.MayDo.Kind.asksAlways
  }
}
