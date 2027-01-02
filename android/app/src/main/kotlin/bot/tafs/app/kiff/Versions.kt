package bot.tafs.app.kiff

import bot.tafs.app.model.Words
import bot.tafs.app.model.InstantAsString
import java.time.Instant
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

// A taf's versions, kept like app builds (kiff/tafs#107), and the Card draft a version can bring: as tafs cloud and
// KIFF send them. What the app doesn't use is left out, and what it doesn't know yet is ignored.

/** What a version keeps of a trial once it ended: when, how, and KIFF's counts. */
@Serializable
data class TrialSummary(
  @Serializable(with = InstantAsString::class) val started: Instant,
  @Serializable(with = InstantAsString::class) val ended: Instant,
  /** installed, back, idle or replaced. */
  val why: String = "",
  val calls: Int = 0,
  val held: Int = 0,
  val refused: Int = 0,
)

/** One version of a taf: any one can be live, forward or back. */
@Serializable
data class Version(
  val n: Int,
  /** What changed, in plain words. */
  val note: String? = null,
  /** Who made it: the owner's subject, or "setup". */
  val by: String? = null,
  @Serializable(with = InstantAsString::class) val created: Instant,
  val live: Boolean = false,
  /** The KIFF draft whose confirmation brings this version's Card revision, while it isn't confirmed; null: the taf's current Cards. */
  val draft: String? = null,
  /** Its trials that ended, oldest first. */
  val trials: List<TrialSummary>? = null,
  /** Who made it, in tafs cloud's words ("By Coach mode", "By you"); none for one kiff/agents wrote itself. */
  @SerialName("by_words") val byWords: String? = null,
  /** Its person said no to it (tafs cloud's `declined`): listed, and never tried or installed from here. */
  val declined: Boolean = false,
  /** tafs cloud's words for that no, in the person's language; none from an older tafs cloud. */
  @SerialName("declined_words") val declinedWords: String? = null,
)

/** A switch to version n under way: nothing of the taf runs until it ends, with that version live, or is dropped. */
@Serializable
data class Switching(
  val n: Int,
  /** The KIFF draft whose confirmation it waits for. */
  val draft: String? = null,
  @Serializable(with = InstantAsString::class) val at: Instant? = null,
)

/** The taf's versions, oldest first, the live one marked, and a switch under way. */
@Serializable
data class VersionState(val versions: List<Version> = emptyList(), val switching: Switching? = null)

/** A run that waited on the owner's answer and was stopped to let a version in (`stop_blocking`): its message didn't run. */
@Serializable
data class StoppedRun(val run: String, val session: String)

/**
 * A switch begun: the switch, and, when `stop_blocking` stopped a task that waited on the owner's answer, which ones and tafs
 * cloud's words saying so. Both are left out when nothing waiting was stopped.
 */
@Serializable
data class SwitchResponse(
  val switching: Switching,
  val stopped: List<StoppedRun> = emptyList(),
  val words: String? = null,
  /** Where the version's check would move as it goes live, as tafs cloud sends it; any other shape reads as none. */
  @SerialName("check_moved") val checkMovedSent: JsonElement? = null,
  /** What the version changes and whether a plain tap installs it, as tafs cloud sends it; any other shape reads as none. */
  @SerialName("change") val changeSent: JsonElement? = null,
) {
  /** The read the version's check moves to (its tool on its connection's grant) and tafs cloud's words for it, or null. */
  val checkMoved: CheckMoved? get() = CheckMoved.of(checkMovedSent)

  /** tafs cloud's `change` for this switch, or null when it sent none or a shape the app can't read: the install then asks for the fingerprint. */
  val change: VersionChange? get() = VersionChange.of(changeSent)
}

/**
 * What a version changes against the live one, as tafs cloud worked it out for the switch (docs/api.md, the switch's `change`):
 * `words` (only its instructions), `narrow` (a Card draft KIFF confirms in a window: it widens nothing in force) or `widen`
 * (anything else, a definition it couldn't read included), what differs (`changed`), and whether a plain tap installs it
 * (`confirm`: `tap` or `fingerprint`). tafs cloud works it out again when the version goes live and refuses an unsigned install it
 * wouldn't allow, so this decides only what the phone asks first, as iOS's `TafsCloud.VersionChange`.
 */
data class VersionChange(val kind: String, val changed: List<String> = emptyList(), val confirm: String) {
  /** A plain tap installs it: tafs cloud said `tap`, for a kind that widens nothing. A `tap` on `widen`, or on a kind the app doesn't know, asks for the fingerprint all the same. */
  val installsOnTap: Boolean get() = confirm == "tap" && (kind == "words" || kind == "narrow")

  companion object {
    /** Read leniently: anything but an object is none, and a kind or confirm missing or of another type reads as `widen` and `fingerprint`, so an answer the app can't read never installs on a tap. */
    fun of(sent: JsonElement?): VersionChange? = (sent as? JsonObject)?.let { o ->
      fun text(key: String) = (o[key] as? JsonPrimitive)?.takeIf { it.isString }?.content
      VersionChange(
        kind = text("kind") ?: "widen",
        changed = (o["changed"] as? JsonArray)?.mapNotNull { e -> (e as? JsonPrimitive)?.takeIf { it.isString }?.content }.orEmpty(),
        confirm = text("confirm") ?: "fingerprint",
      )
    }
  }
}

/**
 * A version's check moving onto a new connection as it goes live (its old read's connection is gone, and its Card names the
 * same read on another): shown in the confirmation the owner signs, and carried back with the install, which tafs cloud
 * compares before it moves anything. The app decides none of it.
 */
data class CheckMoved(val tool: String, val grant: String, val words: String) {
  companion object {
    /** tafs cloud's `check_moved`: `{tool, grant, words}`, each a non-blank string, or none. */
    fun of(sent: JsonElement?): CheckMoved? = (sent as? JsonObject)?.let { o ->
      fun part(key: String) = (o[key] as? JsonPrimitive)?.takeIf { it.isString }?.content?.takeIf(KiffMapping::shows)
      val tool = part("tool")
      val grant = part("grant")
      val words = part("words")
      if (tool != null && grant != null && words != null) CheckMoved(tool, grant, words) else null
    }
  }
}

/**
 * A version live whose check couldn't be moved after its switch (tafs cloud's `check_not_moved`): its words, and the button
 * that sends the same read back to the live version (its label, and the read). The app decides none of it.
 */
data class CheckNotMoved(val words: String, val label: String, val tool: String, val grant: String) {
  companion object {
    /** `{words, retry: {label, check: {tool, grant}}}`, each a non-blank string, or none. */
    fun of(sent: JsonElement?): CheckNotMoved? = (sent as? JsonObject)?.let { o ->
      fun part(obj: JsonObject?, key: String) = (obj?.get(key) as? JsonPrimitive)?.takeIf { it.isString }?.content?.takeIf { it.isNotBlank() }
      val retry = o["retry"] as? JsonObject
      val check = retry?.get("check") as? JsonObject
      val words = part(o, "words")
      val label = part(retry, "label")
      val tool = part(check, "tool")
      val grant = part(check, "grant")
      if (words != null && label != null && tool != null && grant != null) CheckNotMoved(words, label, tool, grant) else null
    }
  }
}

/**
 * What going live answered about the version's check: moved (`check_moved`), or not moved after the switch (`check_not_moved`).
 * Neither when nothing had to move. [event]: the app event the install carried, as tafs cloud answers it (`event: {trigger,
 * subscribed}`), or null when it carried none or the answer doesn't say.
 */
data class LiveAnswer(val moved: CheckMoved? = null, val notMoved: CheckNotMoved? = null, val event: EventAtInstall? = null)

/**
 * The app event an install carried: its stop, and whether planque subscribed it. Not subscribed leaves it waiting on its own
 * card, as before; subscribed, that card asks nothing more.
 */
data class EventAtInstall(val trigger: String, val subscribed: Boolean) {
  companion object {
    /** tafs cloud's `event`: `{trigger, subscribed}`, with a non-blank trigger and a boolean, or none. */
    fun of(sent: JsonElement?): EventAtInstall? = (sent as? JsonObject)?.let { o ->
      val trigger = (o["trigger"] as? JsonPrimitive)?.takeIf { it.isString }?.content?.takeIf { it.isNotBlank() }
      val subscribed = (o["subscribed"] as? JsonPrimitive)?.takeIf { !it.isString }?.content?.toBooleanStrictOrNull()
      if (trigger != null && subscribed != null) EventAtInstall(trigger, subscribed) else null
    }
  }
}

@Serializable
internal data class LiveResponse(
  @SerialName("check_moved") val checkMovedSent: JsonElement? = null,
  @SerialName("check_not_moved") val checkNotMovedSent: JsonElement? = null,
  @SerialName("event") val eventSent: JsonElement? = null,
) {
  val answer: LiveAnswer get() = LiveAnswer(CheckMoved.of(checkMovedSent), CheckNotMoved.of(checkNotMovedSent), EventAtInstall.of(eventSent))
}

@Serializable
data class CancelledResponse(
  val cancelled: Boolean = false,
  /** The Card the owner confirmed stays in force: the version couldn't go live, so the switch was withdrawn. */
  @SerialName("card_kept") val cardKept: Boolean = false,
  /** Why it didn't go live, in tafs cloud's words, when it says. */
  val words: String? = null,
)

/** A run in the way of an install: one at work, or one waiting on the owner. */
@Serializable
data class BlockingRun(val run: String = "", val session: String = "", val status: String = "", val trigger: String? = null)

/** The taf's open trial: the owner chats with version n under its own trial Card, while the live version keeps its schedule, Card and budget. One per taf. */
@Serializable
data class OpenTrial(
  val id: String = "",
  val n: Int,
  /** The KIFF draft trying as its Card; "" for a trial with no Card of its own ([cardless]). */
  val draft: String,
  /** Its chat, opened with the trial. */
  val session: String? = null,
  @Serializable(with = InstantAsString::class) val started: Instant? = null,
  /** When the owner last wrote in it: unused for 7 days, it ends. */
  @Serializable(with = InstantAsString::class) val used: Instant? = null,
  /** Its guidance, as tafs cloud words it: a badge ("Trial"), a title ("Trying version 2"), what the version changes, the task to try it with, and when it ends unused. */
  val label: String? = null,
  val title: String? = null,
  val changed: String? = null,
  @SerialName("try") val tryWith: String? = null,
  @Serializable(with = InstantAsString::class) val ends: Instant? = null,
  /**
   * A trial with no Card of its own (a taf that works only from its doors, docs/api.md): KIFF refuses every action it
   * tries and nothing is sent. Its Install is /live's for a version with no Card draft, and Go back ends nothing in KIFF.
   */
  val cardless: Boolean = false,
  /** tafs cloud's lines for a trial with no Card, in the person's language; the app writes none of its own. */
  val words: List<String>? = null,
)

@Serializable
internal data class TrialResponse(val trial: OpenTrial? = null)

@Serializable
data class TrialDraftResponse(
  /** The KIFF draft to confirm as the trial's Card; null when the version is tried with no Card ([cardless]). */
  val draft: String? = null,
  @SerialName("check_moved") val checkMovedSent: JsonElement? = null,
  /** No Card draft of its own on a taf with no live Card: the trial opens with no Card and nothing to confirm in KIFF. */
  val cardless: Boolean = false,
  /** tafs cloud's lines for the Try sheet of a trial with no Card, in the person's language. */
  val words: List<String>? = null,
) {
  /** Where the version's check moves as the trial's Install makes it live: shown before the confirmation, carried back with it. */
  val checkMoved: CheckMoved? get() = CheckMoved.of(checkMovedSent)
}

@Serializable
internal data class TrialInstalled(val ended: TrialSummary, @SerialName("check_not_moved") val checkNotMovedSent: JsonElement? = null) {
  /** The version live, its check not moved after the switch: tafs cloud's words and Move the check. */
  val checkNotMoved: CheckNotMoved? get() = CheckNotMoved.of(checkNotMovedSent)
}

/** A trial installed: how it ended, and the check that couldn't be moved as its version went live, if any. */
data class InstalledTrial(val ended: TrialSummary, val checkNotMoved: CheckNotMoved? = null)

/** The session and run one message to a trial started. */
@Serializable
data class TrialTurn(val session: String = "", val run: String = "")

/** What this person may do with a taf, as KIFF answers it: use it, see everyone's work with it, change it. */
@Serializable
data class Access(val use: Boolean = false, val oversee: Boolean = false, val manage: Boolean = false, val groups: List<String>? = null)

@Serializable
internal data class AccessResponse(val agents: Map<String, Access> = emptyMap())

/** One action of a Card as a draft reads it, with its per-call caps. */
@Serializable
data class DraftGrant(
  val action: String,
  val title: String? = null,
  @SerialName("per_action_max") val perActionMax: List<DraftCap>? = null,
  /** The states of the thing acted on that the grant is limited to; none, any. */
  @SerialName("entity_states") val entityStates: List<String>? = null,
  /** The named resources the grant is limited to ("order_id": ["ord_123"]); none, any. */
  val resources: DraftResources? = null,
  /** The answers besides approve and refuse the owner may give on a held call under this grant. */
  @SerialName("next_steps") val nextSteps: List<String>? = null,
  /**
   * The categories the grant opens (K4: irreversible, delete or money, whole or for one argument's value), as KIFF keeps them.
   * Read so the phone compares them: this app draws no line for an opening yet, so a draft that opens anything the Card in force
   * doesn't is never signed here (docs/allow-from-now-on.md).
   */
  val opens: List<kotlinx.serialization.json.JsonElement>? = null,
  /** A purchase rule (KIFF's `purchase`): only KIFF's lines word it, so a grant with one needs them, as one that opens does. */
  val purchase: kotlinx.serialization.json.JsonElement? = null,
  /** KIFF's class for the tool, the kind the grant signs, the least strict kind it may take, and whether review covers it. Read leniently. */
  @SerialName("tool_class") val toolClassValue: JsonElement? = null,
  @SerialName("kind") val kindValue: JsonElement? = null,
  @SerialName("kind_floor") val kindFloorValue: JsonElement? = null,
  /** The kinds the person may sign the grant as, in order (KIFF's `kind_choices`): served, never worked out here. */
  @SerialName("kind_choices") val kindChoicesValue: JsonElement? = null,
  @SerialName("kind_known") val kindKnownValue: JsonElement? = null,
  /** KIFF doesn't know what the tool does (`ToolClass.Unknown`): display only, never a decision on the phone. */
  @SerialName("kind_unknown") val kindUnknownValue: JsonElement? = null,
  /**
   * What KIFF does with the grant's calls on this Card (kiff/cloud handlers/card_gate.go): `none`, `closed`, `asks`, `limits`,
   * `open` or `unknown`; `gate_when`, KIFF's own words for the values an opening holds for; `gate_why` `access` when only the
   * calls that may hand out access get [gate], and `gate_else` what the tool's other calls get. Served, never worked out here.
   */
  @SerialName("gate") val gateValue: JsonElement? = null,
  @SerialName("gate_when") val gateWhenValue: JsonElement? = null,
  @SerialName("gate_why") val gateWhyValue: JsonElement? = null,
  @SerialName("gate_else") val gateElseValue: JsonElement? = null,
  /** `guard` when the only count of every call a [gate] of `limits` rests on is KIFF's own daily safety limit, not the owner's. */
  @SerialName("gate_limit") val gateLimitValue: JsonElement? = null,
  /** `person_read` when the person's signed read is why a [gate] of `limits` lets the calls run within the Card's count. */
  @SerialName("gate_from") val gateFromValue: JsonElement? = null,
) {
  val toolClass: String? get() = text(toolClassValue)
  val kind: String? get() = text(kindValue)
  val kindFloor: String? get() = text(kindFloorValue)
  /** KIFF's [kindChoicesValue] as its words; null when absent or when any entry isn't text, so nothing is offered from it. */
  val kindChoices: List<String>? get() = (kindChoicesValue as? kotlinx.serialization.json.JsonArray)
    ?.map { (it as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { p -> p.isString }?.content ?: return null }
  val gate: String? get() = text(gateValue)
  val gateWhen: String? get() = text(gateWhenValue)
  val gateWhy: String? get() = text(gateWhyValue)
  val gateElse: String? get() = text(gateElseValue)
  val gateLimit: String? get() = text(gateLimitValue)
  val gateFrom: String? get() = text(gateFromValue)
  val kindKnown: Boolean get() = (kindKnownValue as? JsonPrimitive)?.takeIf { !it.isString }?.content == "true"
  val kindUnknown: Boolean get() = (kindUnknownValue as? JsonPrimitive)?.takeIf { !it.isString }?.content == "true"
  private fun text(v: JsonElement?): String? = (v as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim()?.takeIf { it.isNotEmpty() }

  /** Its openings as comparable text, each a canonical JSON object, in order. */
  val openTerms: List<String> get() = opens.orEmpty().map { Jcs.canonical(it) }.sorted()
}

/** A grant's scope: one parameter, and the values it may act on. */
@Serializable
data class DraftResources(val parameter: String = "", val values: List<String> = emptyList())

/** A per-call cap: `unit` and `scale` when the tool declares them. */
@Serializable
data class DraftCap(val quantity: String, val max: Long = 0, val unit: String? = null, val scale: Int? = null)

/** A total over a window. */
@Serializable
data class DraftAggregate(
  val quantity: String,
  val limit: Long = 0,
  val window: String = "day",
  val unit: String? = null,
  val scale: Int? = null,
  /** What the total counts: `attempts` or `effects`; none is KIFF's default for the quantity. */
  val measure: String? = null,
  /** A string parameter: the limit holds for each of its values apart ("1 a week per invoice"); none, one limit for every call. */
  val per: String? = null,
)

/** A Card's terms alone: what `current` holds. */
@Serializable
data class DraftTerms(
  /** The Card in force's own id, when KIFF sends it: it must be the Card `revises` names (HoldAllow.matches). */
  val id: String? = null,
  val grants: List<DraftGrant>? = null,
  val aggregates: List<DraftAggregate>? = null,
  @SerialName("on_exceed") val onExceed: String? = null,
  @SerialName("lines") val kiffLines: List<String>? = null,
  /** Every holder of the Card, the first its subject. */
  val subjects: List<String>? = null,
  @SerialName("valid_from") val validFrom: String? = null,
  @SerialName("valid_until") val validUntil: String? = null,
  val subject: String? = null,
  val domain: String? = null,
  val environment: String? = null,
  /** The time zone its daily totals reset in. */
  val location: String? = null,
  /** How long a held call waits for its answer, in seconds; 0 or none, KIFF's default. */
  @SerialName("hold_expiry_seconds") val holdExpirySeconds: Long? = null,
  @SerialName("revoked_at") val revokedAt: String? = null,
) {
  val lines: List<String> get() = DraftCard(grants, aggregates, onExceed = onExceed, kiffLines = kiffLines).lines
}

/** One Card of a draft, as the owner reads it: each action and its limits. */
@Serializable
data class DraftCard(
  val grants: List<DraftGrant>? = null,
  val aggregates: List<DraftAggregate>? = null,
  /** A revision draft's Card for one the agent holds: that Card's id, and its terms as they are now, so the owner reads now → after. */
  val revises: String? = null,
  val current: DraftTerms? = null,
  /** KIFF says a Card the draft revises keeps its full terms: only KIFF holds both, so the app never works it out from the lines. */
  val unchanged: Boolean? = null,
  /** What KIFF does with a call past a limit: "owner" holds it for the owner, "refuse" refuses it; null from a KIFF that doesn't say. */
  @SerialName("on_exceed") val onExceed: String? = null,
  /** KIFF's own words for the Card, shown as they are: the only words a Card is drawn in. */
  @SerialName("lines") val kiffLines: List<String>? = null,
  /** Every holder the Card would have; none on a revision keeps the Card's, unless [subject] names another first holder. */
  val subjects: List<String>? = null,
  @SerialName("valid_from") val validFrom: String? = null,
  @SerialName("valid_until") val validUntil: String? = null,
  val subject: String? = null,
  val domain: String? = null,
  val environment: String? = null,
  /** The time zone its daily totals reset in; none on a revision keeps the Card's. */
  val location: String? = null,
  /** How long a held call waits ("10m", "24h"); none or "keep" on a revision keeps the Card's. */
  @SerialName("hold_expiry") val holdExpiry: String? = null,
  @SerialName("revoked_at") val revokedAt: String? = null,
  /** The Card's id, as the draft will issue it: what [kindsSaid] is keyed by in a confirm. */
  val id: String? = null,
  /** The digest of the "You said…" lines KIFF answered for the person's picks (a preview with them): a confirm is held to it. */
  @SerialName("kinds_said") val kindsSaid: String? = null,
) {
  /** Past a limit, the call asks the owner first: the lines say so, as KIFF's own words do. */
  val asksPastLimits: Boolean get() = onExceed == "owner"

  /**
   * KIFF's lines as the signing screens draw them ([KiffMapping.shownLines]): no direction character, so a shop's or payee's
   * name in a line can't reorder how an amount beside it reads at the moment of signing, and a line left blank dropped. Lines
   * that are all blank are none: the Card is then refused as unworded ([AgentDraft.opensUnworded]).
   */
  val kiffShown: List<String> get() = KiffMapping.shownLines(kiffLines)

  val isUnchanged: Boolean get() = unchanged == true && current != null

  /**
   * The lines the owner approves: KIFF's own, as the signing screens draw them ([kiffShown]). The app never words a Card itself;
   * a Card with terms and no line of KIFF's is unworded, and its draft is refused before anything is drawn or signed
   * ([AgentDraft.opensUnworded]).
   */
  val lines: List<String> get() = kiffShown
}

/** An agent's Card confirming a draft revokes: going back to a version that didn't hold it, with its terms now. */
@Serializable
data class DraftRetired(val id: String, val current: DraftTerms? = null)

/** The held call a draft's confirm answered, as KIFF says: its id, and "approved" or why it wasn't. */
@Serializable
data class DraftHold(val id: String = "", val status: String = "")

/**
 * One line of what a draft lets its agent do, as KIFF serves it (`lines`, design/card-lines.md): its group, its category's id
 * and the owner's words, and for a replying door's line, the door. KIFF checks them against the Cards; the app only draws them.
 */
@Serializable
data class DraftLine(
  val group: String = "",
  val category: String = "",
  val words: String = "",
  val door: String? = null,
  /** KIFF says it may stand under Details before a yes, on the same card and word for word (the owner's shorter card). */
  val folded: Boolean = false,
  /** What a line of several says, one by one, only where their words joined with " · " are the line's ([DraftLines]). */
  val terms: List<DraftTerm> = emptyList(),
) {
  companion object {
    /** The groups, in the order they're drawn. A line in any other group makes the whole list unread ([DraftLines]). */
    val GROUPS = listOf("goes_ahead", "asks_first", "hands_to_you", "cant")

    /**
     * The categories whose name says more than their line does, listed under Details for those drawn on top; "unclear" and
     * "closed" only repeat their line, and an id KIFF adds later has no name. As the iPhone's `namedCategories`.
     */
    val NAMED_CATEGORIES = listOf("read", "search", "change", "send", "identity", "data_out", "money")

    /**
     * The one kind of term that may go under Details: how it buys. A figure, a total, a way to pay, the shops, the address,
     * whom the order names and what asks stay on top whatever their mark, so a fault that folds a sum away never reaches the
     * screen; a kind KIFF adds later stays on top too. As the iPhone's `foldableTerms`.
     */
    val FOLDABLE_TERMS = setOf("fills_in")

    /**
     * What the card draws before the yes (the owner's shorter card, as the iPhone's `layout()`): on top, by group, each line
     * that isn't folded, and a line that buys term by term with its folded terms left out; under Details, on the same card and
     * word for word, every folded line and term, then the categories drawn on top, once each and none of what it can't do.
     * Were every line folded, none is; a line whose every term is folded is drawn whole.
     */
    fun layout(lines: List<DraftLine>): DraftLayout {
      val fold = lines.any { !it.folded }
      val folded = mutableListOf<String>()
      val categories = mutableListOf<String>()
      val top = GROUPS.mapNotNull { g ->
        val rows = mutableListOf<DraftRow>()
        for (l in lines.filter { it.group == g }) {
          if (fold && l.folded) { folded += l.words; continue }
          val folds = { t: DraftTerm -> t.folded && t.kind in FOLDABLE_TERMS }
          val terms = if (l.terms.any { !folds(it) }) l.terms else emptyList()
          if (terms.isEmpty()) rows += DraftRow(l.words, l.category)
          else terms.forEach { t -> if (folds(t)) folded += t.words else rows += DraftRow(t.words, l.category) }
          if (g != "cant" && l.category in NAMED_CATEGORIES && l.category !in categories) categories += l.category
        }
        rows.takeIf { it.isNotEmpty() }?.let { g to it.toList() }
      }
      return DraftLayout(top, folded.toList(), categories.toList())
    }

    /** A group's heading, in the app's words (as the iPhone's): Goes ahead, Asks you first, Hands to you, Can't. */
    fun heading(group: String): String? = when (group) {
      "goes_ahead" -> Words.MayDo.goesAhead
      "asks_first" -> Words.MayDo.asksFirst
      "hands_to_you" -> Words.MayDo.handsToYou
      "cant" -> Words.MayDo.cant
      else -> null
    }
  }
}

/** One thing a line of several says ([DraftLine.terms]): its kind, its words, and whether KIFF says it may fold. */
@Serializable
data class DraftTerm(val kind: String = "", val words: String = "", val folded: Boolean = false)

/** A row drawn on top of the card: a line's words, or one of its terms, with the line's category. */
data class DraftRow(val words: String, val category: String)

/** What the card draws before the yes ([DraftLine.layout]): on top by group, and under Details. */
data class DraftLayout(val top: List<Pair<String, List<DraftRow>>>, val folded: List<String>, val categories: List<String>)

/**
 * A draft's lines, all or nothing: a line that isn't an object, sits in a group this build doesn't know, or has no words makes the
 * whole list absent, so the draft is drawn from its Cards as before, never with a line missing. A category this build doesn't
 * know keeps its line: it's drawn with no label.
 */
object DraftLines : kotlinx.serialization.KSerializer<List<DraftLine>?> {
  override val descriptor = JsonElement.serializer().descriptor
  override fun deserialize(decoder: kotlinx.serialization.encoding.Decoder): List<DraftLine>? {
    val d = decoder as kotlinx.serialization.json.JsonDecoder
    val e = d.decodeJsonElement() as? JsonArray ?: return null
    // Every line's words (and door) without direction characters, as every signing screen reads KIFF's lines
    // (KiffMapping.shownLines): a served line can't reorder an amount or a payee. A line left blank by that makes the whole list
    // unread, so the Cards are drawn, rather than a line (a Can't) being dropped without a word.
    val lines = e.map { el ->
      val o = el as? JsonObject ?: return null
      // Its mark and its terms are read on their own: anything but true keeps a line on top, and terms of another shape are no
      // terms, so the line is drawn whole; neither makes the list unread.
      JsonObject(o - "folded" - "terms").let { runCatching { d.json.decodeFromJsonElement(DraftLine.serializer(), it) }.getOrNull() }
        ?.let { it.copy(words = KiffMapping.visible(it.words), door = it.door?.takeIf(KiffMapping::shows)?.let(KiffMapping::visible)) }
        ?.takeIf { it.group in DraftLine.GROUPS && KiffMapping.shows(it.words) }
        ?.let { it.copy(folded = (o["folded"] as? JsonPrimitive)?.let { f -> !f.isString && f.content == "true" } == true, terms = terms(o["terms"], it.words)) }
        ?: return null
    }
    return lines.ifEmpty { null }
  }

  /**
   * A line's terms, only where every one reads and their words joined with " · " are exactly the line's: else none, and the
   * line is drawn whole, so a term is never drawn that the signed line doesn't say. As the iPhone's `terms(_:joinedAs:)`.
   */
  internal fun terms(e: JsonElement?, line: String): List<DraftTerm> {
    val raw = (e as? JsonArray)?.takeIf { it.isNotEmpty() } ?: return emptyList()
    val read = raw.map { t ->
      val o = t as? JsonObject ?: return emptyList()
      val kind = (o["kind"] as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim()?.takeIf { it.isNotEmpty() } ?: return emptyList()
      val words = (o["words"] as? JsonPrimitive)?.takeIf { it.isString }?.content?.let(KiffMapping::visible)?.takeIf(KiffMapping::shows) ?: return emptyList()
      DraftTerm(kind, words, folded = (o["folded"] as? JsonPrimitive)?.let { f -> !f.isString && f.content == "true" } == true)
    }
    return if (read.joinToString(" · ") { it.words } == line) read else emptyList()
  }
  override fun serialize(encoder: kotlinx.serialization.encoding.Encoder, value: List<DraftLine>?) {
    val j = encoder as kotlinx.serialization.json.JsonEncoder
    j.encodeJsonElement(value?.let { v -> JsonArray(v.map { j.json.encodeToJsonElement(DraftLine.serializer(), it) }) } ?: kotlinx.serialization.json.JsonNull)
  }
}

/** A draft of an agent's Cards, as KIFF keeps it: what confirming it would issue, change or remove. */
@Serializable
data class AgentDraft(
  val id: String,
  @SerialName("agent_id") val agentId: String = "",
  /** draft (waits for someone who may confirm it), confirming, confirmed, rolling_back, failed, discarding, discarded, claimed. */
  val status: String = "",
  val version: String = "",
  @SerialName("card_ids") val cardIds: List<String>? = null,
  val reason: String? = null,
  /** The Cards it would issue, as the owner reads them before confirming. */
  val cards: List<DraftCard>? = null,
  val label: String? = null,
  val retires: List<DraftRetired>? = null,
  /** Shown once, when an agent with no tools is submitted: tafs cloud claims the agent's key with it, so the key never reaches the phone. */
  @SerialName("claim_secret") val claimSecret: String? = null,
  /**
   * In [claimSecret]'s place, to a session that approves nothing (KIFF's `approval_mode: view`, kiff/cloud#527): the claim sealed
   * to tafs cloud's key, which only tafs cloud opens. This phone never opens it; `/v1/setup` takes it as it came (docs/coach.md).
   */
  @SerialName("sealed_claim") val sealedClaim: String? = null,
  /** What became of the held call a confirm named (KiffClient.confirmDraft with a hold): "approved", or why not. */
  val hold: DraftHold? = null,
  /** The held call a draft was made from (KIFF's allow-draft), when KIFF says. */
  @SerialName("from_hold") val fromHold: String? = null,
  /** An agent drafted with no tools (Coach's own start): confirming it issues no Card to name. */
  @SerialName("no_tools") val noTools: Boolean? = null,
  /**
   * What its owner reads, by group and category, when KIFF serves it (design/card-lines.md), as `category_lines`, KIFF's name
   * for them: drawn in place of the Cards' own lines; absent or unread, the Cards are drawn as before. Part of the draft's
   * version, so the approval signs them as it signs the draft.
   */
  @SerialName("category_lines") @Serializable(with = DraftLines::class) val lines: List<DraftLine>? = null,
  /** KIFF's own title for the draft, in the reader's words (`card_title`): what a computer's ask for it is headed by. */
  @SerialName("card_title") val cardTitle: String? = null,
  /** What the taf is for, as its person signs it with this version (`job`), and quoted in [cardTitle]. None where it says nothing. */
  val job: String? = null,
  /** What confirming it also connects, as KIFF keeps it with the draft (`connections`): each one is said by a line of KIFF's. */
  val connections: List<kotlinx.serialization.json.JsonElement>? = null,
) {
  val confirmed: Boolean get() = status == "confirmed"

  /**
   * Whether KIFF heads this draft's card by a taf's name: KIFF keeps that name as its [label], and with none it draws "The taf's
   * Card". Read from KIFF's field, never guessed from the title's words; a computer's ask for one with none is Decline alone.
   */
  val namesTaf: Boolean get() = label?.let { KiffMapping.shows(it) } == true

  /** KIFF's title as it's drawn over the lines, cleaned as every served line is; none where it sends none or none that reads. */
  val shownTitle: String?
    get() = cardTitle?.let { KiffMapping.visible(it).trim() }?.takeIf { KiffMapping.shows(it) }

  /**
   * A job is signed with this version and its words can't be put before the person: KIFF's title, which quotes it, doesn't read,
   * and neither does the job itself. Approve waits then, since a yes would sign what the taf is for unseen.
   */
  val jobUnshown: Boolean
    get() = !job.isNullOrBlank() && shownTitle == null && !KiffMapping.shows(KiffMapping.visible(job).trim())

  /** What heads the lines: KIFF's title, or, where its title doesn't read, the job alone, quoted. */
  val headline: String?
    get() = shownTitle ?: job?.let { KiffMapping.visible(it).trim() }?.takeIf { KiffMapping.shows(it) }?.let { "“$it”" }

  /**
   * A connection the draft makes without KIFF's line for it: fewer "connection" lines than connections, or no lines at all. A
   * yes that connects an app is given only on a card that says which app; such a draft is never approved here.
   */
  val connectsUnworded: Boolean
    get() = connections.orEmpty().size > lines.orEmpty().count { it.category == "connection" }

  /** KIFF took the owner's signature for it: confirmed, or confirmed and its key claimed since. */
  val signed: Boolean get() = status == "confirmed" || status == "claimed"

  /** Signed, and with a Card to name: what a signed approval's folded line names and lists. */
  val signedCard: Boolean get() = signed && noTools != true

  /**
   * A Card with terms (grants or totals) that comes without KIFF's own lines: a new Card's terms, the terms in force it revises,
   * or a Card it retires. Only KIFF words a Card (cardwords, in the reader's language); the app never does, so a Card KIFF sent
   * no line for would be drawn with nothing to read. [KiffClient.draft] refuses such a draft before anything is drawn or signed
   * (`card_words_missing`). The name is the iPhone's and the Mac's, for the same rule.
   */
  val opensUnworded: Boolean
    get() {
      // KIFF's lines as drawn: blank or direction-only lines are no words, so they never stand in for an opening's.
      fun unworded(lines: List<String>?, grants: List<DraftGrant>?, aggregates: List<DraftAggregate>?) =
        KiffMapping.shownLines(lines).isEmpty() && (!grants.isNullOrEmpty() || !aggregates.isNullOrEmpty())
      fun unworded(t: DraftTerms?) = t != null && unworded(t.kiffLines, t.grants, t.aggregates)
      return cards.orEmpty().any { c -> unworded(c.kiffLines, c.grants, c.aggregates) || unworded(c.current) } ||
        retires.orEmpty().any { unworded(it.current) }
    }

  /**
   * Takes a Card away ([retires]) and not one of KIFF's lines was read: nothing on the phone says what goes. The app never works out
   * what goes by itself, so such a draft is never approved here ([KiffClient]'s read refuses it, in Coach's chat and in Versions
   * alike). Lines are read whole or not at all ([DraftLines]), so one this build can't read leaves none. A change KIFF can't say
   * whole is never served (kiff/cloud `changeUnread`), and one that moves a sum retires a Card with neither "No longer" nor "As
   * before" and is said by its new lines: so the rule asks whether lines were read, and not which. The name is Windows' (`GoesUnsaid`).
   */
  val takesAwayUnsaid: Boolean
    get() = !retires.isNullOrEmpty() && lines.isNullOrEmpty()

  /**
   * Draws nothing at all where its yes would be given: served lines that are none, or, with none served, no Card with a line that
   * shows. A version's sheet gives no yes over it ([drawable]). The name is Windows' (`Blank`).
   */
  val drawsNothing: Boolean
    get() = if (lines != null) lines.isEmpty() else cardLines.all { KiffMapping.shownLines(it).isEmpty() }

  /**
   * Read, with something to read: what a version's sheet and its Install question give a yes over. A draft that connects an app
   * without KIFF's line for each connection isn't: where this build couldn't read KIFF's lines, the Cards' own lines are drawn
   * instead, and they don't say what the yes connects ([connectsUnworded]).
   */
  val drawable: Boolean get() = cards != null && !drawsNothing && !connectsUnworded

  /**
   * What Coach's card gives a yes over, once read: what the taf is for can be put before the person ([jobUnshown]), and each
   * connection the yes makes stands in KIFF's own line for it ([connectsUnworded]), as Needs you asks of a computer's ask.
   */
  val signable: Boolean get() = !jobUnshown && !connectsUnworded

  /** The served lines by group, in the drawn order: only groups with a line, each line in KIFF's order. */
  val linesByGroup: List<Pair<String, List<DraftLine>>>
    get() = lines.orEmpty().let { ls -> DraftLine.GROUPS.mapNotNull { g -> ls.filter { it.group == g }.takeIf { it.isNotEmpty() }?.let { g to it } } }

  /**
   * What the owner reads for this draft where it's folded to its words: its served lines in their groups' order (Goes ahead, Asks
   * you first, Hands to you, Can't), each group under its heading, so a Can't line never reads as a permission; else each Card's
   * lines. The folded and signed rows draw the same headings ([bot.tafs.app.views.DraftLinesFolded]).
   */
  val readLines: List<String>
    get() = if (lines != null) linesByGroup.flatMap { (g, ls) -> listOfNotNull(DraftLine.heading(g)) + ls.map { it.words } } else cardLines.flatten()

  /**
   * Whether the per-tool kinds are asked under this draft: only where KIFF serves no lines. With lines, those say what it may do,
   * by category, and no row per tool goes under them (design/card-lines.md).
   */
  val asksToolKinds: Boolean get() = lines == null

  /** Whether KIFF approved held call [id] with this confirm, so it's answered already. */
  fun approvedHold(id: String): Boolean = hold?.id == id && hold.status == "approved"

  /**
   * Each Card's lines, as the owner reads them together before one confirmation signs them all: KIFF's own, always. Every place
   * that shows a draft's Cards reads them from here.
   */
  val cardLines: List<List<String>>
    get() {
      return cards.orEmpty().map { it.lines }
    }
}
