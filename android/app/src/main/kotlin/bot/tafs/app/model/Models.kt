package bot.tafs.app.model

import java.text.NumberFormat
import java.time.Instant
import java.util.Currency
import java.util.Locale
import java.util.UUID
import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder

/** An instant as RFC 3339 text: read with a "Z" or any offset, as KIFF writes them, with or without fractions. */
object InstantAsString : KSerializer<Instant> {
  override val descriptor = PrimitiveSerialDescriptor("Instant", PrimitiveKind.STRING)
  override fun serialize(encoder: Encoder, value: Instant) = encoder.encodeString(value.toString())
  override fun deserialize(decoder: Decoder): Instant {
    val raw = decoder.decodeString()
    return runCatching { Instant.parse(raw) }.getOrNull() ?: java.time.OffsetDateTime.parse(raw).toInstant()
  }
}

fun newId(): String = UUID.randomUUID().toString()

/**
 * An amount as an integer, with what it means when that is known: a unit (a currency code such
 * as "EUR", or another unit) and its decimal places.
 *
 * Without a unit it is a bare number and is shown as stored: the app never guesses a currency or
 * a scale, and never lets it read like money ("30 000 (no currency)", kiff/tafs#309).
 */
@Serializable
data class Money(val minor: Long, val currency: String? = null, val scale: Int = 0) : Comparable<Money> {
  val hasUnit: Boolean get() = currency != null

  override fun compareTo(other: Money): Int = minor.compareTo(other.minor)

  /** Adding to zero takes the other side's unit, so sums start from [ZERO]. */
  operator fun plus(other: Money): Money {
    val unit = if (minor == 0L && !hasUnit) other else this
    return of(minor + other.minor, unit.currency, unit.scale)
  }

  /** The amount in whole units: 2550 at scale 2 is 25.5. */
  val value: java.math.BigDecimal get() = java.math.BigDecimal.valueOf(minor, scale)

  /**
   * The amount as shown: with its unit, or saying it has none (kiff/tafs#309). An amount with no
   * currency is the vendor's own number, often its smallest unit (cents), so it never stands
   * alone where money would.
   */
  val formatted: String get() = if (hasUnit) figure else Words.Card.noCurrency(figure)

  /** The amount without the "no currency" note: for a figure whose words say it once. */
  val figure: String
    get() {
      // In the app's language, never the phone's region, with the amount's own currency: its symbol, never converted.
      val locale = Res.locale
      val unit = currency ?: return NumberFormat.getIntegerInstance(locale).format(minor)
      val whole = minor % power(scale) == 0L
      val digits = if (whole) 0 else scale
      val code = unit.uppercase()
      val iso = runCatching { Currency.getInstance(code) }.getOrNull()
      if (iso != null) {
        val f = NumberFormat.getCurrencyInstance(locale)
        f.currency = iso
        f.minimumFractionDigits = digits
        f.maximumFractionDigits = digits
        return f.format(value)
      }
      val f = NumberFormat.getNumberInstance(locale)
      f.minimumFractionDigits = digits
      f.maximumFractionDigits = digits
      return "${f.format(value)} $unit"
    }

  companion object {
    val ZERO = bare(0)

    /** A number with no declared unit; a unit-less amount has no decimal places. */
    fun of(minor: Long, currency: String?, scale: Int) = Money(minor, currency, if (currency == null) 0 else scale)
    fun bare(value: Long) = Money(value, null, 0)
    fun usd(dollars: Double) = Money(Math.round(dollars * 100), "USD", 2)
    /** The sample's money: euros, written as the phone's locale writes them. */
    fun eur(euros: Double) = Money(Math.round(euros * 100), "EUR", 2)

    private fun power(n: Int): Long {
      var p = 1L
      repeat(maxOf(n, 0)) { p *= 10 }
      return p
    }
  }
}

/**
 * A total's window in the owner's words: [label] ends a limit ("€300 a day"), [current] names its use so far ("€40 used
 * today"). The sample's own three, and KIFF's windows by KIFF's names, in the words tafs cloud sends with them, so a
 * rolling or lifetime total never reads as a day (docs/tafs.md).
 */
@Serializable
enum class Window {
  day,
  week,
  month,
  calendar_day,
  rolling_24h,
  rolling_1h,
  rolling_7d,
  lifetime;

  val label: String
    get() = when (this) {
      day, calendar_day -> Words.Card.Window.aDay
      week -> Words.Card.Window.aWeek
      month -> Words.Card.Window.aMonth
      rolling_24h -> Words.Card.Window.anyDay
      rolling_1h -> Words.Card.Window.anyHour
      rolling_7d -> Words.Card.Window.anyWeek
      lifetime -> Words.Card.Window.inTotal
    }

  val current: String
    get() = when (this) {
      day, calendar_day -> Words.Card.Window.today
      week -> Words.Card.Window.thisWeek
      month -> Words.Card.Window.thisMonth
      rolling_24h -> Words.Card.Window.lastDay
      rolling_1h -> Words.Card.Window.lastHour
      rolling_7d -> Words.Card.Window.lastWeek
      lifetime -> Words.Card.Window.soFar
    }
}

/** What happens to an action the Card does not allow. */
@Serializable
enum class Outside {
  /** Waits for the owner. */
  hold,

  /** Refused without asking. */
  refuse,
}

/** One line of a Card: the limits on one kind of action. */
@Serializable
data class CardRule(
  val id: String = newId(),
  /** "refund", "pay_invoice", "grant_access" */
  val action: String,
  /** "Refunds" */
  val label: String,
  val perAction: Money? = null,
  val perWindow: Money? = null,
  val countPerWindow: Int? = null,
  val window: Window = Window.day,
  /** Never allowed, whatever the amount. */
  val never: Boolean = false,
  /** Allowed only with the owner's answer. */
  val alwaysAsk: Boolean = false,
  val outside: Outside = Outside.hold,
  /** Answers the owner may give besides approve and refuse, when held. */
  val nextSteps: List<String> = emptyList(),
  /**
   * Of perWindow, the extra room KIFF says is active (given on a held call), the Card's own limit,
   * and when the room ends, as KIFF says them: shown apart from the Card's own total, never worked
   * out here.
   */
  val extraRoom: Money? = null,
  val baseLimit: Money? = null,
  @Serializable(with = InstantAsString::class) val roomEnds: Instant? = null,
) {
  /** The Card's own total for its window: KIFF's, without the extra room in it. */
  val ownTotal: Money? get() = if (extraRoom != null) baseLimit ?: perWindow else perWindow

  /** "+30 US$ extra room until 00:00", when KIFF says there is some. */
  val roomWords: String?
    get() {
      val extra = extraRoom ?: return null
      if (baseLimit == null) return null
      return roomEnds?.let { Words.Card.extraRoomUntil(extra.formatted, endsWords(it)) } ?: Words.Card.extraRoom(extra.formatted, window.current)
    }

  val summary: String
    get() {
      if (never) return Words.Card.Rule.never
      if (alwaysAsk) return Words.Card.Rule.alwaysAsks
      val parts = mutableListOf<String>()
      if (outside == Outside.hold) {
        // Past a limit the call asks the owner, in the words KIFF's Cards use: "up to $40 each; more asks you first".
        perAction?.let { parts += Words.Card.Rule.upToEach(it.formatted) }
        ownTotal?.let { parts += Words.Card.Rule.totalThenAsks(it.formatted, window.label) }
        roomWords?.let { parts += it }
        countPerWindow?.let { parts += if (it == 0) Words.Card.Held.eachCallAsks else Words.Card.Rule.callsThenAsks(count = it, window = window.label) }
        return parts.joinToString(" · ")
      }
      perAction?.let { parts += Words.Card.Rule.atMostEach(it.formatted) }
      // A bare total and a count read apart (kiff/tafs#94): "10 in total a day · 20 calls a day".
      ownTotal?.let { parts += if (it.hasUnit) Words.Card.amountWindow(it.formatted, window.label) else Words.Card.Rule.inTotal(it.formatted, window.label) }
      roomWords?.let { parts += it }
      countPerWindow?.let { parts += Words.Card.Rule.calls(count = it, window = window.label) }
      return parts.joinToString(" · ")
    }
}

/** A Card's total for its window and what it has used: null when KIFF couldn't read it, never shown as zero. */
@Serializable
data class CardTotal<V>(
  val limit: V,
  val used: V?,
  val window: Window,
  /** Of limit, the extra room KIFF says is active, the Card's own limit, and when the room ends; null without any. */
  val extra: V? = null,
  val base: V? = null,
  @Serializable(with = InstantAsString::class) val roomEnds: Instant? = null,
  /** KIFF's words for how much of it is from calls the tool refused, which count until KIFF confirms nothing moved; null for none. */
  val pending: String? = null,
  /** KIFF's words for why its amount has no currency (a tool the Card grants isn't connected); null otherwise. */
  val unitWords: String? = null,
  /** What's left of [limit] this window, as KIFF says it; null where it says none. Drawn as served, never limit minus used. */
  val remaining: V? = null,
)

/**
 * One KIFF Card, drawn on its own (kiff/tafs#211): a taf can hold several, each with its own
 * limits and balance, and a test Card is kept apart from the live one.
 */
@Serializable
data class TafCard(
  val id: String,
  /** Its own title from KIFF, else its main tool's. */
  val title: String,
  /** The environment KIFF scopes it to, as KIFF names it; empty for every environment. */
  val environment: String = "",
  /** It covers what the taf does for real: production, or every environment. */
  val live: Boolean = true,
  val active: Boolean = true,
  @Serializable(with = InstantAsString::class) val expires: Instant? = null,
  val rules: List<CardRule>,
  /** Its money total, at the ceiling it has now. */
  val total: CardTotal<Money>? = null,
  /** Its count of calls. */
  val calls: CardTotal<Int>? = null,
  /** How this is counted, per tool, in KIFF's words; empty when KIFF has none. */
  val counted: List<bot.tafs.app.kiff.CountedTool> = emptyList(),
  /** Its totals for each item apart, as tafs cloud says them: each item has its own count, so none shows a used or left. */
  val eachItem: List<String> = emptyList(),
  /** The Card in force in KIFF's own words, as its owner signed it, its purchase rule included; empty when KIFF sends none. */
  val kiffLines: List<String> = emptyList(),
  /** Several Cards shown as one: each Card's own lines in KIFF's words, in order, never merged. */
  val kiffCardLines: List<List<String>> = emptyList(),
) {
  /** KIFF's words for this Card in force, a block per Card: what's drawn in place of the app's words for its limits. */
  val kiffBlocks: List<List<String>> get() = if (kiffLines.isNotEmpty()) listOf(kiffLines) else kiffCardLines
  /** The pill on the face: the environment it's scoped to ("TEST"); nothing for a Card that acts for real. */
  val environmentLabel: String? get() = if (live || environment.isEmpty()) null else environment.uppercase()

  data class Hero(val figure: String, val words: String)

  /**
   * The face's big figure and the words under it: what's left of the money total, else of the
   * calls. Use KIFF couldn't read shows the limit alone, never as zero left or used.
   */
  val hero: Hero?
    get() {
      total?.let { t ->
        // An amount with no currency says so once, after the words, and its figures stand bare
        // beside it: "30 000 left today of 30 000 · no currency" (kiff/tafs#309).
        val unitless = !t.limit.hasUnit
        val shown = { m: Money -> if (unitless) m.figure else m.formatted }
        val note = if (unitless) " · " + Words.Card.Hero.noCurrency else ""
        val left = t.remaining
        if (left != null && left.currency == t.limit.currency && left.scale == t.limit.scale) {
          // The Card's own total and the extra room apart, as KIFF says them.
          if (t.extra != null && t.base != null) {
            val words = t.roomEnds?.let { Words.Card.Hero.leftOfExtraUntil(t.window.current, shown(t.base), shown(t.extra), endsWords(it)) }
              ?: Words.Card.Hero.leftOfExtra(t.window.current, shown(t.base), shown(t.extra))
            return Hero(shown(left), words + note)
          }
          return Hero(shown(left), Words.Card.Hero.leftOf(t.window.current, shown(t.limit)) + note)
        }
        return Hero(shown(t.limit), Words.Card.Hero.useUnavailable(t.window.label) + note)
      }
      calls?.let { c ->
        val left = c.remaining ?: return Hero(Res.number(c.limit), Words.Card.Hero.callsUseUnavailable(c.window.label))
        return Hero(Res.number(left), Words.Card.Hero.callsLeftOf(count = left, window = c.window.current, limit = Res.number(c.limit)))
      }
      return null
    }

  /**
   * The hero as one line, for where its figure isn't drawn apart (a Card's row, TalkBack): with a calls total whose use was read,
   * `card.calls_left_line`, so each language puts the count where it belongs ("180 calls left today of 200"; Korean puts it
   * last); otherwise the figure, then its words, as before (as iOS's `TafCard.heroLine`, #1567).
   */
  val heroLine: String?
    get() {
      val hero = hero ?: return null
      val c = calls?.takeIf { total == null }
      val left = c?.remaining ?: return "${hero.figure} ${hero.words}"
      return Words.Card.callsLeftLine(count = left, window = c.window.current, limit = Res.number(c.limit))
    }

  /** What's left, short enough for a Card's edge in the stack: "US$170 left", "998 calls left". */
  val leftLine: String?
    get() {
      val hero = hero ?: return null
      total?.let { t ->
        val figure = if (t.limit.hasUnit) hero.figure else Words.Card.noCurrency(hero.figure)
        // The hero says what's left only when KIFF says it, in the limit's own unit.
        val leftShown = t.remaining != null && t.remaining.currency == t.limit.currency && t.remaining.scale == t.limit.scale
        return if (leftShown) Words.Card.figureLeft(figure) else figure
      }
      calls?.let { c -> c.remaining?.let { return Words.Card.callsLeft(count = it) } }
      return null
    }

  /**
   * The face's small lines under the figure: the main tool's limit for one call and what happens
   * above it, then how many more tools the Card covers. A Card with no figure shows its first
   * lines instead.
   */
  val facts: List<String>
    get() {
      val out = mutableListOf<String>()
      if (hero == null) {
        out += rules.take(2).map { Words.Card.ruleLine(it.label.lowercase(), it.summary) }
        if (rules.size > 2) out += Words.Card.more(count = rules.size - 2)
        return out
      }
      rules.firstOrNull { it.perAction != null }?.let { rule ->
        out += if (rule.outside == Outside.hold) Words.Card.Rule.upToEach(rule.perAction!!.formatted) else Words.Card.Rule.atMostEachRefusedAbove(rule.perAction!!.formatted)
      }
      if (rules.size > 1) out += Words.Card.tools(count = rules.size)
      return out
    }

  companion object {
    /**
     * One Card from a taf's lines as the app had them before KIFF's Cards came apart: a draft's,
     * the sample's, or a list from an older tafs cloud.
     */
    fun merged(
      id: String, title: String, rules: List<CardRule>, expires: Instant?, active: Boolean = true,
      used: Map<String, Money> = emptyMap(), unknown: Set<String> = emptySet(), counted: Map<String, Int> = emptyMap(),
    ): TafCard {
      var card = TafCard(id = id, title = title, active = active, expires = expires, rules = rules)
      val money = rules.firstOrNull { it.perWindow != null }
      val count = rules.firstOrNull { it.countPerWindow != null }
      if (money?.perWindow != null) {
        val limit = money.perWindow
        val read = used[money.action] ?: if (money.action in unknown) null else Money.of(0, limit.currency, limit.scale)
        // No KIFF here (the sample, a draft, an older tafs cloud): what's left is this card's own, the one place it's worked out.
        card = card.copy(total = CardTotal(limit, read, money.window, remaining = read?.let { Money.of(maxOf(0, limit.minor - it.minor), limit.currency, limit.scale) }))
      } else if (count?.countPerWindow != null) {
        // As the money total: no count is none used, unless KIFF couldn't read it.
        val callsUsed = counted[count.action] ?: if (count.action in unknown) null else 0
        card = card.copy(calls = CardTotal(count.countPerWindow, callsUsed, count.window, remaining = callsUsed?.let { maxOf(0, count.countPerWindow - it) }))
      }
      return card
    }
  }
}

/** The authority a taf holds. KIFF enforces it in production; the app shows it. */
@Serializable
data class Card(
  val rules: List<CardRule>,
  val issuedBy: String,
  /** When the Card ends; null when it has no end (KIFF gives no valid_until). */
  @Serializable(with = InstantAsString::class) val expires: Instant? = null,
  val revoked: Boolean = false,
  /** False for a taf tafs cloud says never had a Card: its page draws none, and never as revoked. */
  val issued: Boolean = true,
)

@Serializable
enum class TafState {
  working,
  waiting,
  idle,
  paused,
  revoked,

  /** Halted, on its own or with its account (kiff/tafs#236, item 13): nothing of it runs until resumed. */
  halted;

  val label: String
    get() = when (this) {
      working -> Words.Taf.State.working
      waiting -> Words.Taf.State.waiting
      idle -> Words.Taf.State.ready
      paused -> Words.Taf.State.paused
      revoked -> Words.Taf.State.stopped
      halted -> Words.Taf.State.halted
    }
}

@Serializable
data class AvatarRim(val visible: Boolean = false, val tint: String = "active", val length: Float = 0.22f)

@Serializable
data class Taf(
  val id: String = newId(),
  val name: String,
  val job: String,
  val tools: List<String>,
  val colorIndex: Int,
  val card: Card,
  val state: TafState = TafState.idle,
  val now: String = Words.Taf.State.ready,
  /** `at_risk` or `failing` while [now] is tafs cloud's idle work line, its health reason, which Home tints amber or red. */
  val nowHealth: String? = null,
  /** Spent so far in the current window, per rule action. */
  val used: Map<String, Money> = emptyMap(),
  /** Rule actions whose use KIFF could not read: shown as unknown, never as zero. Null in sample mode. */
  val usageUnknown: Set<String>? = null,
  val counted: Map<String, Int> = emptyMap(),
  /** A short word beside its name, as tafs cloud sends it: "Trial" for an open trial's entry (kiff/tafs#247). */
  val badge: String? = null,
  /** Each of its KIFF Cards on its own, the live ones first (kiff/tafs#211); null from an older tafs cloud, and in the sample. */
  val kiffCards: List<TafCard>? = null,
  /** The KIFF Cards this taf holds, when signed in to KIFF: the live ones, which revoking stops. */
  val kiffCardIds: List<String> = emptyList(),
  /** tafs cloud's id for it, which its chat and runs are under; null for an agent tafs doesn't run, and in the sample. */
  val cloudId: String? = null,
  /** Another agent whose setup stopped partway: a tap opens Coach's chat where it stopped (docs/tafs.md). */
  val finish: bot.tafs.app.kiff.HomeFinish? = null,
  /** Its labels, by id, as tafs cloud lists them on Home. */
  val labels: List<String> = emptyList(),
  /** Whether this person may ask it something in its chat, as tafs cloud says (`may_ask`); never worked out here. */
  val mayAsk: Boolean = false,
  /** A taf being set up that the person who started it may drop: tafs cloud's words, and its Cards in [kiffCardIds]. */
  val discard: bot.tafs.app.kiff.HomeDiscard? = null,
  /** Its schedule is paused on tafs cloud: no run starts. Its Cards aren't touched. */
  val paused: Boolean = false,
  /** When its schedule runs it next, as tafs cloud says. */
  @Serializable(with = InstantAsString::class) val nextRun: Instant? = null,
  /** tafs cloud's words for the next run ("Next run Mon 08:00"), drawn in place of the app's own format of [nextRun]. */
  val nextRunWords: String? = null,
  /**
   * tafs cloud's `work.attention` (docs/api.md): its line is the taf's status alone, with no state chip and no next run, so a taf
   * whose app is signed out never reads "Ready" beside it.
   */
  val attention: Boolean = false,
  /** It works from its chat: no schedule runs it, so there's nothing to run now or pause (kiff/tafs#138). */
  val worksFromChat: Boolean = false,
  /** tafs cloud's line for a taf with no schedule ("Works from its doors and its chat"), drawn on its Runs panel in place of the app's own. */
  val workLine: String? = null,
  /** Where its results go, of tafs' own places, as tafs cloud lists them; none listed, only its door's reply. */
  val results: List<String> = emptyList(),
  /** The clock its times are in, as tafs cloud says it: "Times in Europe/Paris". */
  val timeZoneWords: String? = null,
  /** In a tablet's sidebar now, as tafs cloud says (`relevant_now`): a held call, a step, a knock, a run or a change in a day. */
  val relevantNow: Boolean? = null,
  /** While its schedule still runs in another zone, what tafs cloud says about it. */
  val scheduleTimeZoneWords: String? = null,
  val avatarRim: AvatarRim? = null,
  /** The knocks waiting at its doors, as tafs cloud's Home counts them for whoever manages it: Needs you lists the taf while any wait. */
  val knocks: Int = 0,
  /** The replies waiting at its doors for the owner to send them, as Home counts them: Needs you lists the taf while any wait. */
  val heldReplies: Int = 0,
  /** The newest held reply's line, in tafs cloud's words ("Refunds wrote a reply to Ben. It waits for you to send it."). */
  val heldReplyLine: String? = null,
  /** That reply's run, and tafs cloud's words for setting it aside: both, or Needs you's row has no Set aside. */
  val heldReplyRun: String? = null,
  val heldReplySetAside: String? = null,
) {
  val initial: String get() = name.take(1).uppercase()

  /**
   * What a rule has used this window. Nothing used reads as zero in the limit's own unit ("$0"),
   * never as a bare zero, which would say "no currency".
   */
  fun usedOf(rule: CardRule): Money =
    used[rule.action] ?: rule.perWindow?.let { Money.of(0, it.currency, it.scale) } ?: Money.ZERO

  /** The Cards its page draws: each KIFF Card, else its lines as one Card. */
  val shownCards: List<TafCard>
    get() {
      // In tafs cloud's order: it puts first the Card that has used the most of its limit. The app sorts nothing itself.
      if (!kiffCards.isNullOrEmpty()) return kiffCards
      // A taf that never had a Card (tafs cloud's `issued`) has none to draw.
      if (!card.issued) return emptyList()
      return listOf(TafCard.merged("merged", name, card.rules, card.expires, !card.revoked, used, usageUnknown ?: emptySet(), counted))
    }
}

/** A taf as drafted from the owner's words, before its Card is issued. */
data class TafDraft(
  val name: String,
  val job: String,
  val tools: List<String>,
  val rules: List<CardRule>,
  val templateKey: String? = null,
)

/** A note a taf wrote down about how the owner likes the job done. */
data class MemoryNote(val id: String, val path: String, val content: String, val updatedAt: Instant) {
  /** The note's name, from its path: "/customers/acme.md" reads "customers · acme". */
  val title: String
    get() = path.split("/").filter { it.isNotEmpty() }.joinToString(" · ") { it.replace(".md", "").replace("-", " ") }
}

/** An action a taf asked to take. */
@Serializable
data class ProposedAction(
  val action: String,
  /** "Refund order #1042" */
  val summary: String,
  val amount: Money? = null,
  /** What the taf saw, in one line. */
  val context: String = "",
)

/**
 * What a hold says when it's back after the owner gave it extra room (KIFF keeps its id): the first step went through, and
 * why one more answer is needed, in KIFF's own reason. Two steps, as KIFF keeps them: extra room raises a total, and doesn't
 * itself pass a limit for one call.
 */
object SecondStep {
  fun words(reason: String): String =
    Words.NeedsYou.secondStep(reason.trim().trimEnd('.'))
}

/**
 * What a held money call moves, as KIFF served it (`moves`): [read] with KIFF's own [text] ("€20.00"), or not read, when KIFF
 * couldn't read an amount in a currency. With no `moves` (absent or null) the card is as before; a `moves` sent in any shape
 * but KIFF's ([read]) reads as unread, never as the figure worked out from the parameters.
 */
@Serializable
data class HeldMoves(val read: Boolean, val text: String? = null) {
  companion object {
    /**
     * KIFF's `moves`: none only when it's absent (or JSON null), for a KIFF before it, so the card is as before. Once it's there,
     * KIFF's own amount in its exact shape, and anything else is read as KIFF couldn't read it: the figure worked out from the
     * call's parameters never comes back by way of a shape this app can't read.
     */
    fun read(v: kotlinx.serialization.json.JsonElement?): HeldMoves? {
      if (v == null || v is kotlinx.serialization.json.JsonNull) return null
      return exact(v) ?: HeldMoves(false)
    }

    private fun exact(v: kotlinx.serialization.json.JsonElement): HeldMoves? {
      val o = v as? kotlinx.serialization.json.JsonObject ?: return null
      val read = (o["read"] as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { !it.isString }?.content
      if (read == "false") return HeldMoves(false)
      if (read != "true") return null
      fun num(k: String) = (o[k] as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { !it.isString }?.content?.toLongOrNull()
      val minor = num("minor") ?: return null
      val scale = num("scale")?.takeIf { it >= 0 } ?: return null
      val currency = (o["currency"] as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content
      // Without direction characters, as every line the person signs from: KIFF's amount can't be reordered on the card.
      val text = (o["text"] as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content?.let(bot.tafs.app.kiff.KiffMapping::visible)
      if (currency == null || !Regex("^[A-Z]{3}$").matches(currency) || text.isNullOrBlank()) return null
      if (minor < 0) return null
      return HeldMoves(true, text)
    }
  }
}

/** An action outside the Card, waiting for the owner. */
@Serializable
data class HeldCall(
  val id: String = newId(),
  val tafId: String,
  val proposed: ProposedAction,
  /** "Over $50 each" */
  val reason: String,
  /**
   * [reason] with KIFF's line breaks kept, when it has any (a per-send ask: what it sends, to whom, the subject, the message). The
   * card draws it whole, in a box; every one-line place (Home's row, the watch, the Record) keeps [reason].
   */
  val reasonLines: String? = null,
  @Serializable(with = InstantAsString::class) val heldAt: Instant,
  @Serializable(with = InstantAsString::class) val expiresAt: Instant,
  /** KIFF's id for this held call, when it came from KIFF. */
  val kiffId: String? = null,
  /** What a held money call moves, as KIFF read it; none for a call that isn't money, or from an older KIFF. */
  val moves: HeldMoves? = null,
  /** The proposal KIFF held, which its record files the call under. */
  val proposalId: String? = null,
  /** KIFF's accounting version for the hold, signed with the answer. */
  val accountingVersion: Int? = null,
  /**
   * Whether approving it once can pass it (kiff/tafs#138, item 49): not when it's over a total
   * the Card keeps across calls (a day's), which only a change to the Card can lift.
   */
  val approvableOnce: Boolean = true,
  /**
   * A field KIFF sent for the person to see before saying yes didn't read (its summary, why, the money, a detail line, the mail, the
   * window, or the answer's accounting version): the call is listed, with Refuse only, and never approved or allowed from now on.
   */
  val unreadable: Boolean = false,
  /** Whether it offers "Allow this from now on": KIFF's `allowable`, and only when every field read ([unreadable] false). */
  val allowable: Boolean = false,
  /** Other answers the Card allows besides approve and refuse ("return first"). */
  val nextSteps: List<String> = emptyList(),
  /** What the call is on, one line each, as KIFF keeps its arguments. */
  val details: List<String>? = null,
  /** The taf's line on why, as KIFF kept it (`taf_reason`), as plain text: drawn under "The taf says", apart from KIFF's face. */
  val tafSays: String? = null,
  /** What it's on, in the taf's words, as KIFF kept it (`taf_about`): "Order 1042". Plain text, under "The taf says". */
  val tafAbout: String? = null,
  /**
   * Coach asks to install a version (kiff/tafs#206): approving it is installing it, switch and Card first, then this answer, in one
   * confirmation. Null for any other call.
   */
  val install: VersionInstall? = null,
  /** KIFF's kind for the exception (`card_unit` for a currency the Card has no limit for), as it came. */
  val kind: String? = null,
  /** Each breach's outcome, as KIFF names it (`per_action_exceeded`, `limit_reached`, `resource_not_on_card`). */
  val breachOutcomes: List<String> = emptyList(),
  /** A held mail send as it will leave (KIFF's `mail`, [bot.tafs.app.kiff.HeldMail]): drawn in place of the reason's lines. */
  val mail: bot.tafs.app.kiff.HeldMail? = null,
  /** A held step in the owner's Chrome, as plain text: drawn on the card under KIFF's own amount and action, never in their place. */
  val browser: BrowserStep? = null,
  /**
   * It asks for a fill in the person's Chrome (docs/chrome.md): allowed only through the release card, with its release, never
   * by Approve once, Extra room or a standing rule. Read from the hold as sent, so a block that can't be drawn still counts.
   */
  val needsRelease: Boolean = false,
  /**
   * KIFF's `browser_sha256` for a held sealed fill, as sent: every answer to the hold signs it as `kiff.answer.v1`'s ninth line,
   * Refuse included (KIFF checks the answer over it). Null for any other hold.
   */
  val browserSha256: String? = null,
  /**
   * A held purchase (docs/purchases.md): KIFF's case and its words, as the hold's `purchase` block came. Approve once and Refuse
   * only, approved only from its own card; null for any other hold, and for one whose block can't be read ([purchaseLine] says).
   */
  val purchase: PurchaseApproval? = null,
  /**
   * The answer's purchase line (`purchase:<case_id>:<version>:<digest>`) for a held purchase whose case could be read, even when
   * its words couldn't: every answer to it, Refuse included, signs it last. Null for any other hold.
   */
  val purchaseLine: String? = null,
  /** The hold carries a `purchase` block, readable or not: a purchase is never answered as an ordinary held call. */
  val isPurchase: Boolean = false,
)

/** A held purchase as KIFF serves it on the hold (contracts/purchase.json, `approval.value`): what the card draws and the answer signs. */
@Serializable
data class PurchaseApproval(val caseId: String, val version: Int, val digest: String, val words: PurchaseWords) {
  /** What every answer to it signs as its last line. */
  val line: String get() = bot.tafs.app.kiff.PurchaseHold.line(caseId, version, digest)
}

/** KIFF's words for a held purchase, every line as it came: the app writes none of its own here. */
@Serializable
data class PurchaseWords(
  val title: String,
  val subtitle: String? = null,
  val total: String,
  val totalNote: String? = null,
  /** Where it's delivered: signed with the case, so a purchase without it isn't drawn. */
  val delivery: String,
  val showMore: String? = null,
  /** What the toggle says while the lines are open; KIFF's `show_less`. */
  val showLess: String? = null,
  val lines: List<PurchaseLine> = emptyList(),
  val charges: List<PurchaseCharge> = emptyList(),
  val priceRule: String? = null,
  val grant: String? = null,
  val buysNow: String? = null,
  val nothingUntil: String? = null,
  val reason: String? = null,
  /** The fingerprint prompt's words: what the owner confirms ("Buy from Papeterie Lumière · €84.20"). */
  val prompt: String,
  /** Who sells it and who buys it, KIFF's `bought_for` ("Sold by Test Pens, bought for you by tafs."). */
  val boughtFor: String? = null,
  /** The Card it's bought under, KIFF's `card`, when the Card has a name ("Under your Card "Test shop buyer"."). */
  val card: String? = null,
  /** What the owner's statement will show, KIFF's `statement`, or that it isn't known yet: never guessed. */
  val statement: String? = null,
)

@Serializable
data class PurchaseLine(val name: String, val quantity: String, val amount: String)

@Serializable
data class PurchaseCharge(val name: String, val amount: String)

/** The taf and version a held version_install names, as Coach sent them: the taf's id in tafs cloud, or its name. */
@Serializable
data class VersionInstall(val taf: String, val n: Int)

/**
 * The owner's answer to a held call: approve it once, refuse it, or refuse it with one of the
 * Card's next steps for the taf to follow ("Return first").
 */
@Serializable
sealed interface Answer {
  /** The words signed and sent, stable across versions. */
  val wireName: String

  @Serializable
  data object ApproveOnce : Answer {
    override val wireName get() = "approve-once"
  }

  @Serializable
  data object Refuse : Answer {
    override val wireName get() = "reject"
  }

  @Serializable
  data class NextStep(val step: String) : Answer {
    override val wireName get() = "reject:$step"
  }

  /**
   * Change, on a held mail send: refuses it with the person's own words for the taf ([note], KIFF's refusal `note`, signed by its
   * hash in `kiff.answer.v1`), and no next step. The words only refuse: a changed send is a new hold and a new card.
   */
  @Serializable
  data class Change(val note: String) : Answer {
    override val wireName get() = "reject"
  }

  /**
   * Gives the call's Card the extra room this call needs, until that total resets (kiff/tafs#211, 6.13):
   * KIFF's change-card, the only answer that passes a call over a total kept across calls.
   */
  @Serializable
  data object ExtraRoom : Answer {
    override val wireName get() = "change-card"
  }
}

/** The answer as KIFF's signed answer message, `kiff.answer.v1`, names it: a next step is a refusal with its step beside it. */
val Answer.kiffName: String
  get() = when (this) {
    Answer.ApproveOnce -> "approve-once"
    Answer.Refuse, is Answer.NextStep, is Answer.Change -> "reject"
    Answer.ExtraRoom -> "change-card"
  }

/** The owner's answer to a held call, as KIFF's activity says it: approved once or refused, signed on which device. */
@Serializable
data class RecordAnswer(
  val decision: String,
  /** The answerer's role ("admin"), not who they are. */
  val by: String? = null,
  /** The person reading answered it themselves (KIFF knows; a role can't say). */
  val you: Boolean? = null,
  val signed: Boolean? = null,
  val device: String? = null,
  @Serializable(with = InstantAsString::class) val at: Instant? = null,
)

/** A call's KIFF receipt: signed, or pending until KIFF's next sweep (about 30 s). */
@Serializable
data class RecordReceipt(
  @kotlinx.serialization.SerialName("trace_id") val traceId: String,
  val status: String,
)

@Serializable
data class RecordEntry(
  val id: String = newId(),
  val tafId: String,
  val kind: Kind,
  val title: String,
  val detail: String,
  @Serializable(with = InstantAsString::class) val at: Instant,
  /** Present when the owner approved: the signature made on this phone. */
  val signature: String? = null,
  /** The owner approved it (a held call), whatever the tool then did. */
  val ownerApproved: Boolean? = null,
  /** Whether the call only read data. */
  val readOnly: Boolean? = null,
  /** "€150.00", as the Record shows an amount. */
  val amountText: String? = null,
  /**
   * KIFF says the call moved money (its `payment`, or tafs cloud's `money_moved`). Only then does the receipt say "moved" and the
   * Record count it under Money moved; an amount alone (an invoice written, a transfer requested) moved nothing.
   */
  val moneyMoved: Boolean? = null,
  /** The amount as KIFF recorded it, value and unit: checked against the one its receipt signed. */
  val amountValue: String? = null,
  val amountUnit: String? = null,
  /** KIFF's key for the call (the gateway's "tc-…"), what the taf's call_ref names it by. */
  val entityId: String? = null,
  /** KIFF's proposal for the call, the operation: what planque files a Chrome step's pictures under (`?op=`). */
  val proposalId: String? = null,
  /** The tool as KIFF names it ("list_inboxes_k3f9"): which connection it went through. */
  val action: String? = null,
  /**
   * What it acted on, as KIFF signs it: "sha256:<hex>" of the value, and the name of the argument it came
   * from ("payment"). Its value is tafs' own, shown only when it matches KIFF's hash.
   */
  val onHash: String? = null,
  val onArg: String? = null,
  val onValue: String? = null,
  /** The owner's answer to a held call, and its KIFF receipt. */
  val answer: RecordAnswer? = null,
  val receipt: RecordReceipt? = null,
  /** A purchase's line: the case KIFF's signed purchase receipt is read by (docs/purchases.md). */
  val purchaseCase: String? = null,
  /** KIFF's reasons for its decision ("over the €100.00 limit for one refund"). */
  val why: List<String>? = null,
  /** When the call was made (KIFF's first decision), and why it wasn't sent, in KIFF's words. */
  @Serializable(with = InstantAsString::class) val madeAt: Instant? = null,
  val reason: String? = null,
  /** KIFF allowed the call and the vendor refused it, and it still counts against the Card's totals. */
  val refusedByTool: Boolean? = null,
  /** Who refused it at the tool: the vendor as connected, when known. */
  val refusedBy: String? = null,
  /**
   * Its title is this phone's own line for the owner's answer ("Refused by you · 08:56 · …"), so the chat shows it as it
   * is. KIFF's lines, titled by the action, leave it unset.
   */
  val byYou: Boolean? = null,
  /** "Report this payment", when tafs cloud offers it to this person (docs/report-payment.md). */
  val report: bot.tafs.app.kiff.ReportOffer? = null,
  /** When it was reported, as KIFF keeps it: no button from then on, as on iOS. */
  val reportedAt: String? = null,
) {
  /** "payment …QbstR": what it acted on, by the argument's name, when tafs has its value and it matches KIFF's hash. */
  val onText: String?
    get() {
      val value = onValue ?: return null
      val noun = onArg?.replace("_", " ") ?: Words.Record.On.it
      return if (value.length > 6) Words.Record.On.short(noun, value.takeLast(5)) else Words.Record.On.whole(noun, value)
    }

  /** The person reading answered it, as KIFF says (`answer.you`). */
  val answeredByOwner: Boolean get() = answer?.you == true

  /** Who answered, in words: "you", or by KIFF's role for them ("an admin"). */
  val answerer: String
    get() {
      if (answeredByOwner) return Words.Record.Answerer.you
      val role = answer?.by?.takeIf { it.isNotEmpty() } ?: return Words.Record.Answerer.someoneElse
      // A whole phrase per role, since the article follows each language's grammar; a role KIFF adds later is named.
      return when (role) {
        "admin" -> Words.People.RolePhrase.admin
        "editor" -> Words.People.RolePhrase.editor
        "approver" -> Words.People.RolePhrase.approver
        "viewer" -> Words.People.RolePhrase.viewer
        "member" -> Words.People.RolePhrase.member
        "manager" -> Words.People.RolePhrase.manager
        "owner" -> Words.People.RolePhrase.owner
        else -> Words.People.RolePhrase.other(role = role.replace("_", " "))
      }
    }

  /** Who decided: its Card, the owner or another person (approving or refusing), or KIFF's refusal. */
  val decidedLine: String
    get() {
      answer?.let { return if (it.decision == "refused") Words.Record.Decided.refusedBy(answerer) else Words.Record.Decided.approvedBy(answerer) }
      return when (kind) {
        Kind.refused -> Words.Record.Decided.refusedByCard
        Kind.held -> Words.Record.Decided.waitingForYou
        Kind.revoked -> Words.Card.cardRevoked
        Kind.started -> Words.Record.Decided.cardIssued
        else -> if (ownerApproved == true) Words.Record.Decided.approvedByYou else Words.Record.Decided.withinCard
      }
    }

  /** What became of it at the tool. */
  val resultLine: String
    get() = when (kind) {
      Kind.done, Kind.approved -> Words.Record.Result.done
      Kind.refused, Kind.revoked -> Words.Record.nothingSent
      Kind.notDone -> Words.Record.Result.notDone
      Kind.held -> Words.Record.Result.nothingSentYet
      Kind.sending -> Words.Record.Result.noAnswerYet
      Kind.unknown -> Words.Record.Result.unknown
      Kind.started -> Words.Record.Result.started
      Kind.inTafs -> ""
    }

  /**
   * done and approved: the tool did it. notDone: allowed, but the tool refused it or it was never
   * sent. sending: sent, the tool hasn't answered. unknown: whether the tool did it isn't known
   * (kiff/tafs#115).
   */
  @Serializable
  enum class Kind {
    done, approved, refused, held, unknown, revoked, started, notDone, sending,

    /** Something done in tafs itself, not a call: a halt, a resume, a door's knock (kiff/tafs#236). */
    inTafs,
  }

  /**
   * The action's title, whole, with its amount after it: "Save a dispute response · US$800". Never cut at an article, which made
   * "Save US$800" read as saving the money.
   */
  val titleWithAmount: String
    get() {
      val money = amountText ?: return title
      return "$title · $money"
    }
}

/** A taf's latest run on tafs cloud, as its page shows it: when, whether it's still running, and what it reported. */
data class RunReport(
  val session: String? = null,
  val at: Instant? = null,
  /** "running" while it works, "idle" once it has stopped. */
  val status: String? = null,
  val text: String = "",
  val error: String? = null,
) {
  val finished: Boolean get() = status != null && status != "running"
}

/**
 * The home list's order while it's on screen: a refresh updates each row in place and never moves one under the owner's finger.
 * A taf newly waiting on the owner still goes to the top at once, which is what the list is for; a new taf goes last; one gone
 * leaves. The list's own order (waiting first, then the latest used) applies again when the owner comes back or pulls.
 */
object ListOrder {
  /** What the list showed: its tafs' ids in order, and which were waiting on the owner. */
  data class Shown(val ids: List<String>, val waiting: Set<String>)

  fun hold(shown: Shown?, listed: List<String>, waiting: Set<String>): List<String> {
    if (shown == null) return listed
    val newlyWaiting = listed.filter { it in waiting && it !in shown.waiting }
    val kept = shown.ids.filter { it in listed && it !in newlyWaiting }
    val added = listed.filter { it !in shown.ids && it !in newlyWaiting }
    return newlyWaiting + kept + added
  }
}

/**
 * A held browser step as the card draws it (docs/chrome.md, "The phone approval card"): each piece plain text, one paragraph, with
 * no character that reorders a line. [lines] are the checkout's, one each ("2 × Blue pen · 3.00"); [chrome] the paired Chrome's name.
 */
@Serializable
data class BrowserStep(
  val site: String,
  val origin: String,
  val action: String,
  val pageTitle: String? = null,
  val excerpt: String? = null,
  val lines: List<String> = emptyList(),
  val chrome: String? = null,
)
