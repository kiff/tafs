package bot.tafs.app.model

import bot.tafs.app.kiff.DraftCard
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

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
  /** For a gated kind (irreversible, delete, money), what KIFF does with its calls on these Cards; [Gate.none] for the others. */
  val gate: Gate = Gate.none,
) {
  /**
   * What KIFF does with a gated kind's calls on these Cards (kiff/cloud mandate/evaluate.go, handlers/proposals_class.go classInto):
   * closed unless every Card covering the action opens the kind whole; opened, a money call asks every time whatever the Card opens;
   * an irreversible call asks unless every covering Card also holds a count, which then lets it run within that count; a delete runs
   * within the Cards' limits. Never "asks" from the kind alone.
   */
  enum class Gate { none, asks, limits, closed }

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
      rows += ToolKindRow(g.action, g.title?.takeIf { it.isNotBlank() } ?: g.action, kind, cls, sureness, choices(floor, cls), g.kindUnknown,
        gate(cards, g.action, kind, reviewed = g.kindKnown))
    }
    return rows
  }

  /** Irreversible, delete and money: KIFF refuses their calls unless the Cards open them (kiff/cloud mandate.go GatedClass). */
  fun gated(kind: ToolKind): Boolean = kind == ToolKind.irreversible || kind == ToolKind.delete || kind == ToolKind.money

  /**
   * What KIFF does with [action]'s calls of [kind] on these Cards ([ToolKindRow.Gate]). Every Card that covers the action must open
   * the kind whole (an opening for one argument's value leaves the rest closed). Then money asks on every call; irreversible asks
   * unless review covers the tool ([reviewed], KIFF's `kind_known`) and every covering Card holds a count above 0 for all its calls,
   * and is drawn within limits only then, since KIFF lets a count answer an irreversible call only when review classed it
   * (kiff/cloud handlers/proposals_class.go classInto: an unreviewed one asks each call, "KIFF can't tell whether it moves money").
   * A signed kind KIFF may also run within the count is drawn as asking: the line never says less asking than KIFF does. Delete
   * runs within the Cards' limits.
   */
  fun gate(cards: List<DraftCard>, action: String, kind: ToolKind, reviewed: Boolean): ToolKindRow.Gate {
    if (!gated(kind)) return ToolKindRow.Gate.none
    val covering = cards.filter { c -> c.grants.orEmpty().any { it.action == action } }
    val opened = covering.isNotEmpty() && covering.all { c ->
      c.grants.orEmpty().filter { it.action == action }.any { g -> g.opens.orEmpty().any { opensWhole(it, kind) } }
    }
    return when {
      !opened -> ToolKindRow.Gate.closed
      kind == ToolKind.money -> ToolKindRow.Gate.asks
      kind == ToolKind.irreversible && (!reviewed || !covering.all { c -> c.aggregates.orEmpty().any { it.quantity.trim() == "count" && it.limit > 0L && it.per.isNullOrBlank() } }) ->
        ToolKindRow.Gate.asks
      else -> ToolKindRow.Gate.limits
    }
  }

  /** An opening of [kind] for every call: its class, and no argument it's limited to. */
  private fun opensWhole(o: JsonElement, kind: ToolKind): Boolean {
    val obj = o as? JsonObject ?: return false
    val cls = (obj["class"] as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim()
    val arg = obj["argument"]
    val noArgument = arg == null || arg is JsonNull || ((arg as? JsonPrimitive)?.takeIf { it.isString }?.content?.isBlank() == true)
    return cls == kind.wire && noArgument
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

  /**
   * The rows by kind, reads first and money last, and within a gated kind by what KIFF does with its calls (asked, open within
   * limits, closed), so one heading never holds two rules: a refund that asks and a lookup that's closed are two headings.
   */
  fun groups(rows: List<ToolKindRow>): List<Pair<ToolKind, List<ToolKindRow>>> =
    ToolKind.entries.flatMap { k ->
      listOf(ToolKindRow.Gate.none, ToolKindRow.Gate.asks, ToolKindRow.Gate.limits, ToolKindRow.Gate.closed).mapNotNull { gate ->
        rows.filter { it.kind == k && it.gate == gate }.takeIf { it.isNotEmpty() }?.let { k to it }
      }
    }

  /** A kind's name on the screen. */
  fun name(kind: ToolKind): String = when (kind) {
    ToolKind.read -> Words.MayDo.Kind.read
    ToolKind.write -> Words.MayDo.Kind.change
    ToolKind.irreversible -> Words.MayDo.Kind.irreversible
    ToolKind.delete -> Words.MayDo.Kind.delete
    ToolKind.money -> Words.MayDo.Category.money
  }

  /**
   * How a group's calls run, as KIFF decides them on these Cards: a gated kind's from its [ToolKindRow.Gate], never from the kind
   * alone (a money lookup its Card doesn't open is closed, never "asks you every time"; an opened one asks only where the Card asks).
   */
  fun rule(kind: ToolKind, gate: ToolKindRow.Gate = ToolKindRow.Gate.none): String = when {
    kind == ToolKind.read -> Words.MayDo.Kind.readRule
    kind == ToolKind.write -> Words.MayDo.Kind.changeRule
    gate == ToolKindRow.Gate.asks -> if (kind == ToolKind.money) Words.MayDo.Kind.asksAlways else Words.MayDo.Kind.asksEach
    gate == ToolKindRow.Gate.limits -> Words.MayDo.Kind.openedLimits
    else -> Words.MayDo.Kind.closed
  }
}
