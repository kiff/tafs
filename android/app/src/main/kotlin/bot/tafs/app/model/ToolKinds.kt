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
  /** What KIFF does with the grant's calls on its Card, as KIFF serves it (`gate`); [Gate.missing] when it serves none. */
  val gate: Gate = Gate.missing,
  /** KIFF's own words for the values an opening holds for (`gate_when`), drawn as served; null when it holds for every call. */
  val gateWhen: String? = null,
  /** Only the calls that may hand out access get [gate] (`gate_why: access`); the tool's other calls get [gateElse]. */
  val access: Boolean = false,
  /** What the tool's other calls get when [access] (`gate_else`); null otherwise. */
  val gateElse: Gate? = null,
  /** The only count of all calls that [Gate.limits] rests on is KIFF's daily safety limit (`gate_limit: guard`), not the owner's. */
  val guardLimit: Boolean = false,
  /**
   * KIFF serves `gate_from: person_read` beside a [Gate.limits] gate for every call: the person's signed read is why its calls run
   * within the Card's count. Read from that mark alone, never from the signed kind: with no mark, or a mark beside any other gate,
   * an access gate or a value this app doesn't know, the row is drawn as its gate says.
   */
  val saidReads: Boolean = false,
) {
  /**
   * What KIFF does with the grant's calls on its Card, served by KIFF (kiff/cloud handlers/card_gate.go) and never worked out here:
   * none for a read or a change, closed where the Card doesn't open the call's class, asks, limits within a count of all the Card's
   * calls, open for an opened delete nothing counts, and unknown while KIFF can't yet say whether a call hands out access.
   * [missing] is a grant KIFF served no gate for: drawn as not known, never a softer line.
   */
  enum class Gate(val wire: String?) {
    none("none"), asks("asks"), limits("limits"), open("open"), closed("closed"), unknown("unknown"), missing(null);

    companion object {
      /** The served value, or [missing] for none or one this app doesn't know. */
      fun of(wire: String?): Gate = entries.firstOrNull { it.wire != null && it.wire == wire } ?: missing
    }
  }

  /**
   * Known only when KIFF says review covers the tool (`kind_known`); guessed when its floor is below its class (KIFF guessed from
   * the name and lets the person lower it); else unmarked: a floor at the class alone doesn't say anything was reviewed.
   */
  enum class Sureness { known, guessed, unmarked }

  /** KIFF doesn't know the tool and its app marks it read-only (`kind_floor: read`): the person may say it only reads. */
  val readFloor: Boolean get() = choices.firstOrNull() == ToolKind.read && toolClass > ToolKind.read

  /**
   * "It only reads" is offered only where the drafted kind is above a read: on a Card that already signs it a read, saying it
   * again would change nothing, so that row offers no such pick and its why is the change's.
   */
  val mayBeSaidToRead: Boolean get() = readFloor && kind > ToolKind.read

  /** "not known" is drawn wherever KIFF says so; the "{app} marks it as read-only" line only on a read floor. */
  val notKnown: Boolean get() = unknown

  /**
   * KIFF served no gate for its calls, can't say yet whether a call hands out access, or served `none` on a kind that isn't a
   * read or a change (a signed kind below KIFF's floor drawn at the class): the row reads "not known" and says why.
   */
  val gateNotKnown: Boolean get() = gate == Gate.unknown || gate == Gate.missing ||
    (gate == Gate.none && kind != ToolKind.read && kind != ToolKind.write)
}

/**
 * The person's picks on the change sheet, by draft, and how to make one. Kept by the model, so the setup approval's confirm can
 * carry them: KIFF's setup confirm takes the person's kinds and holds them to the lines they read (design/coach-tool-kinds.md §4).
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
  /**
   * The Cards KIFF read for exactly the person's current picks on [key]: the approval draws their lines, and its rows' gates
   * ([ToolKinds.withGatesOf]), only from this. A preview read for other picks (one since changed) is none, so the sheet falls back
   * to the drafted Cards rather than draw a read that no longer matches the picks.
   */
  fun picked(key: String): bot.tafs.app.kiff.AgentDraft? = previews[key]?.takeIf { it.first == picks[key] }?.second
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
      val access = g.gateWhy == "access"
      // A gate_why this app doesn't read says the gate covers only some calls, in a way not drawn here: not known.
      val gate = if (g.gateWhy == null || access) ToolKindRow.Gate.of(g.gate) else ToolKindRow.Gate.missing
      rows += ToolKindRow(g.action, g.title?.takeIf { it.isNotBlank() } ?: g.action, kind, cls, sureness, choices(g.kindChoices), g.kindUnknown,
        gate = gate, gateWhen = g.gateWhen, access = access,
        // No gate_else with an access gate: every call of the tool can give someone access (KIFF's HandsOutEvery).
        gateElse = if (access) g.gateElse?.let { ToolKindRow.Gate.of(it) } else null, guardLimit = g.gateLimit == "guard",
        // "you said it only reads": KIFF's mark beside a limits gate for every call, never on an access gate's other calls.
        saidReads = g.gateFrom == "person_read" && gate == ToolKindRow.Gate.limits && !access)
    }
    return rows
  }

  /**
   * [rows] with each row's gate as KIFF serves it in [picked], the Cards read for exactly the person's current picks: the same sheet
   * draws the picked Cards' lines, so its gates follow them, never the unpicked read's. Only the gate's fields come from [picked]
   * (`gate`, `gate_when`, `gate_why`, `gate_else`, `gate_limit`); the kind, its choices and the signed "you said it only reads" stay
   * as drafted, so a pick can still be taken back. A row [picked] doesn't carry keeps its own gate. Null [picked]: [rows] as they are.
   */
  fun withGatesOf(rows: List<ToolKindRow>, picked: List<DraftCard>?): List<ToolKindRow> {
    if (picked == null) return rows
    val served = rows(picked).associateBy { it.action }
    return rows.map { row ->
      served[row.action]?.let { p ->
        row.copy(gate = p.gate, gateWhen = p.gateWhen, access = p.access, gateElse = p.gateElse, guardLimit = p.guardLimit)
      } ?: row
    }
  }

  /**
   * The kinds a row offers: KIFF's `kind_choices` for the grant, in its order, never worked out here. None (so no change is
   * offered) when KIFF serves no list, or one with a kind this app doesn't know.
   */
  fun choices(served: List<String>?): List<ToolKind> =
    served?.map { ToolKind.of(it) ?: return emptyList() }.orEmpty()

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

  /**
   * The picks that lower a kind below what Coach drafted: each one is said on its own line before the fingerprint, and goes to KIFF
   * signed as the person's (`kind_from: person`). A stricter pick lowers nothing.
   */
  fun lowered(rows: List<ToolKindRow>, picks: Map<String, ToolKind>): List<Pair<ToolKindRow, ToolKind>> =
    rows.mapNotNull { r -> picks[r.action]?.takeIf { it in r.choices && it < r.kind }?.let { r to it } }

  /**
   * The rows by kind, reads first and money last, and within a kind by what KIFF serves for their calls (its gate, the values it
   * holds for, and for an access gate what the other calls get), so one heading never holds two rules: a refund that asks and a
   * lookup that's closed are two headings, and so are two asks that hold for different values. A row's own gate is in the key
   * too: two tools headed by their other calls alike, whose access calls ask on one and are closed on the other, are two groups,
   * since a group draws its first row's access line for all of it.
   */
  fun groups(rows: List<ToolKindRow>): List<Pair<ToolKind, List<ToolKindRow>>> =
    ToolKind.entries.flatMap { k ->
      ToolKindRow.Gate.entries.flatMap { gate ->
        // A read KIFF marks the person said sits under its class, never under Reads: KIFF classes it by its class, and only
        // the person's word makes it count as a read.
        // Headed by what the tool's ordinary calls get, where KIFF says (headGate, headKind).
        rows.filter { headKind(it, if (it.saidReads) it.toolClass else it.kind) == k && headGate(it) == gate }
          .groupBy { listOf(it.gate, it.gateWhen, it.access, it.gateElse, it.guardLimit) }.values
          .map { k to it }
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
   * How a group's calls run, from the gate KIFF serves for them (kiff/cloud handlers/card_gate.go), never from the kind alone: a
   * money lookup its Card doesn't open is closed, never "asks you every time". With `gate_when`, the rule holds only for the
   * values KIFF names in its own words, and every other call is closed. A gate KIFF didn't serve, or can't say yet, reads
   * "not known", never a softer line.
   */
  fun rule(row: ToolKindRow): String {
    val rule = ruleOf(headGate(row), headKind(row, row.kind), row.guardLimit)
    return row.gateWhen?.let { Words.MayDo.Kind.ruleWhen(rule = rule, `when` = it) } ?: rule
  }

  /** One gate's rule, for the row's own gate or for what its tool's other calls get. */
  private fun ruleOf(gate: ToolKindRow.Gate, kind: ToolKind, guardLimit: Boolean): String = when (gate) {
    ToolKindRow.Gate.none -> when (kind) {
      ToolKind.read -> Words.MayDo.Kind.readRule
      ToolKind.write -> Words.MayDo.Kind.changeRule
      else -> Words.MayDo.Kind.unknown
    }
    ToolKindRow.Gate.closed -> Words.MayDo.Kind.closed
    ToolKindRow.Gate.asks -> if (kind == ToolKind.money) Words.MayDo.Kind.asksAlways else Words.MayDo.Kind.asksEach
    ToolKindRow.Gate.limits -> if (guardLimit) Words.MayDo.Kind.openedGuardLimit else Words.MayDo.Kind.openedLimits
    ToolKindRow.Gate.open -> Words.MayDo.Kind.openedNoLimit
    ToolKindRow.Gate.unknown, ToolKindRow.Gate.missing -> Words.MayDo.Kind.unknown
  }

  /**
   * For an access gate, the lines under the row: the calls that can give someone access ask, or are closed, and then what the
   * tool's other calls get; or, when every call of the tool can give someone access, that alone. Empty otherwise. The calls that
   * can give someone access ask, or are closed, only where KIFF serves that: a gate it can't say yet, or one this app doesn't know,
   * says neither (the heading reads not known), never a softer line.
   */
  fun accessLines(row: ToolKindRow): List<String> {
    if (!row.access) return emptyList()
    val first = when (row.gate) {
      ToolKindRow.Gate.asks -> Words.MayDo.Kind.accessAsks
      ToolKindRow.Gate.closed -> Words.MayDo.Kind.accessClosed
      else -> null
    }
    val other = row.gateElse ?: return if (first == null) emptyList() else listOf(Words.MayDo.Kind.accessEvery)
    // Headed by the other calls: the access ask, or refusal, is the one line under it.
    if (headGate(row) != row.gate) return listOfNotNull(first)
    return listOfNotNull(first, Words.MayDo.Kind.accessElse(ruleOf(other, row.kind, row.guardLimit)))
  }

  /**
   * The gate a row is headed by: for an access gate that asks or is closed, what KIFF says the tool's other calls get
   * (`gate_else`), the access ask or refusal being the one line under it ([accessLines]); else its own. A gate KIFF can't say
   * yet heads its row "not known", with what the other calls get under it.
   */
  private fun headGate(row: ToolKindRow): ToolKindRow.Gate {
    val other = row.gateElse
    return if (row.access && other != null && (row.gate == ToolKindRow.Gate.asks || row.gate == ToolKindRow.Gate.closed)) other else row.gate
  }

  /**
   * The kind a row's heading is said for: a tool's other calls KIFF lets through as they come (`gate_else: none`) are only ever
   * a read or a plain change, whatever the tool's class (kiff/cloud card_gate.go), so a stricter kind reads as a change.
   */
  private fun headKind(row: ToolKindRow, base: ToolKind): ToolKind =
    if (headGate(row) != row.gate && row.gateElse == ToolKindRow.Gate.none && base > ToolKind.write) ToolKind.write else base

  /**
   * Why a tool KIFF doesn't know runs as its gate says, under the row: asks says it asks each time, closed that KIFF refuses it,
   * unknown that KIFF can't yet say whether a call hands out access, and no gate served that it isn't known. A Card that signs it
   * a read and counts it (limits, open) needs no why line. "{app} marks it as read-only: you can say so" only where this card
   * offers that pick ([offersReads]); on a card that can't change, it just asks each time.
   */
  fun unknownWhy(row: ToolKindRow, app: String, offersReads: Boolean = row.mayBeSaidToRead): String? = when (headGate(row)) {
    ToolKindRow.Gate.asks -> if (offersReads && row.mayBeSaidToRead) Words.MayDo.Kind.unknownWhy(app) else Words.MayDo.Kind.unknownWhyWrite
    ToolKindRow.Gate.closed -> Words.MayDo.Kind.unknownWhyClosedWrite
    ToolKindRow.Gate.unknown -> Words.MayDo.Kind.unknownWhyHandsOut
    ToolKindRow.Gate.missing -> Words.MayDo.Kind.unknownWhyGateMissing
    // `none` on a read or a change needs no why; on a stricter kind its rule reads "not known", as a gate not served.
    ToolKindRow.Gate.none -> if (row.gateNotKnown) Words.MayDo.Kind.unknownWhyGateMissing else null
    ToolKindRow.Gate.limits, ToolKindRow.Gate.open -> null
  }
}
