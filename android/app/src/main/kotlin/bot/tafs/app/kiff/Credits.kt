package bot.tafs.app.kiff

import bot.tafs.app.model.InstantAsString
import java.time.Instant
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// The credits the account's runs used, read-only (docs/accounts.md#credits): tafs cloud's reads, every line in its words. The app
// draws the words as they are and derives nothing from the numbers but their order.

@Serializable
data class CreditsPeriod(
  @Serializable(with = InstantAsString::class) val start: Instant,
  @Serializable(with = InstantAsString::class) val end: Instant,
  val current: Boolean = true,
)

/** One taf's part of the period. `taf` is null on the one row for tafs removed since, which doesn't open. */
@Serializable
data class CreditsTaf(val taf: String? = null, val credits: Int = 0, val runs: Int = 0, val words: String)

/** Coach past its fair use: its runs count, on their own row. */
@Serializable
data class CreditsCoach(val credits: Int = 0, val runs: Int = 0, val words: String)

/** One reason runs weren't counted: `coach`, `trial` or `failed`, and a reason this app doesn't know reads by its words. */
@Serializable
data class CreditsWhy(val why: String = "", val runs: Int = 0, val words: String)

@Serializable
data class CreditsNotCounted(val runs: Int = 0, val words: String, val lines: List<CreditsWhy> = emptyList())

/** `GET /v1/usage/credits`: the period's credits, each taf's, Coach's past its fair use, and what wasn't counted. */
@Serializable
data class Credits(
  val period: CreditsPeriod,
  val credits: Int = 0,
  val runs: Int = 0,
  val words: String,
  val tafs: List<CreditsTaf> = emptyList(),
  val coach: CreditsCoach? = null,
  @SerialName("not_counted") val notCounted: CreditsNotCounted? = null,
  val note: String? = null,
  /** Plan & usage's export, only for someone tafs cloud would answer (`billing.manage`): [CreditsExport]. */
  @Serializable(with = CreditsExportOrNone::class) val export: CreditsExport? = null,
)

/** `export` on `GET /v1/usage/credits` (tafs#2793): the heading, and a row per period the file can be had for. */
@Serializable
data class CreditsExport(val label: String, val periods: List<CreditsExportPeriod> = emptyList()) {
  companion object {
    /** The periods tafs cloud exports; a row for any other is never drawn. */
    val PERIODS = setOf("current", "previous")
  }
}

@Serializable
data class CreditsExportPeriod(val period: String, val label: String)

/**
 * Reads `export` as tafs cloud sends it, keeping only what can be drawn and asked for: its words made visible, only the two
 * periods it exports, each once and with words. Nothing drawable, or a shape the app can't read, is no export, never a failed
 * read of the credits.
 */
object CreditsExportOrNone : kotlinx.serialization.KSerializer<CreditsExport?> {
  override val descriptor = kotlinx.serialization.json.JsonElement.serializer().descriptor
  override fun serialize(encoder: kotlinx.serialization.encoding.Encoder, value: CreditsExport?) = throw UnsupportedOperationException()
  override fun deserialize(decoder: kotlinx.serialization.encoding.Decoder): CreditsExport? {
    val element = (decoder as? kotlinx.serialization.json.JsonDecoder)?.decodeJsonElement() ?: return null
    val read = runCatching { KiffClient.json.decodeFromJsonElement(CreditsExport.serializer(), element) }.getOrNull() ?: return null
    val label = KiffMapping.visible(read.label).takeIf { it.isNotBlank() } ?: return null
    val periods = read.periods.filter { it.period in CreditsExport.PERIODS }.distinctBy { it.period }
      .mapNotNull { p -> KiffMapping.visible(p.label).takeIf { it.isNotBlank() }?.let { p.copy(label = it) } }
    return if (periods.isEmpty()) null else CreditsExport(label, periods)
  }
}

/** What asking for the credits file came to: the file, under a name the app checked, or why not, in words to show. */
sealed interface CreditsFileResult {
  class File(val name: String, val bytes: ByteArray) : CreditsFileResult
  data class Refused(val words: String) : CreditsFileResult
}

/** One run and what it used. `opens`: its row opens the run's request, while kiff/agents keeps the run. */
@Serializable
data class CreditsRun(
  val run: String,
  @Serializable(with = InstantAsString::class) val at: Instant,
  val credits: Int = 0,
  val counted: Boolean = true,
  val why: String? = null,
  val words: String,
  val opens: Boolean = false,
)

/** `GET /v1/usage/credits/tafs/{id}`: one taf's runs in the period, newest first, a page at a time. */
@Serializable
data class TafCredits(
  val period: CreditsPeriod,
  val taf: String,
  val credits: Int = 0,
  val runs: Int = 0,
  val words: String,
  val items: List<CreditsRun> = emptyList(),
  val next: String? = null,
)

/**
 * What the balance offers this person: raising the spend limit, in tafs cloud's words for its button, from the limit now
 * ([fromCents], in [currency]'s smallest unit). [currency] is ISO 4217, the one tafs cloud words every amount in; a tafs cloud
 * from before it sends none.
 */
@Serializable
data class BalanceRaise(val words: String, @SerialName("from_cents") val fromCents: Long? = null, val currency: String? = null) {
  /**
   * The limit now, for the app to format in its own language: none without both the figure and a currency the shared ISO 4217
   * table lists with digits ([Iso4217]), never in one the app assumes. Its decimals are that table's: 2 for EUR, 0 for JPY, 3 for
   * KWD and IQD, never the platform's display digits. None in a code ISO gives no digits (XAU) or doesn't list. A listed code the
   * phone's own currency data lacks (XCG, ZWG on an older Android) is still shown, as the amount and its code.
   */
  val limitNow: bot.tafs.app.model.Money?
    get() {
      val minor = fromCents?.takeIf { it >= 0 } ?: return null
      val code = currency?.takeIf { RAISE_CURRENCY.matches(it) } ?: return null
      val digits = Iso4217.minorDigits(code) ?: return null
      return bot.tafs.app.model.Money(minor, code, digits)
    }

  /**
   * The limit a raise names, only when the person can see it: [fromCents] once [limitNow] is drawn, none otherwise. Raise is
   * offered and signed only with this, so nothing is signed from a figure the screen didn't show.
   */
  val signedFrom: Long? get() = limitNow?.let { fromCents }
}

/** An ISO 4217 code as tafs cloud sends one: three capitals, nothing else. */
private val RAISE_CURRENCY = Regex("^[A-Z]{3}$")

/**
 * The balance now (docs/accounts.md#the-balance-read): `state` ok, warning or waiting, and while waiting `why` (credits_used_up,
 * limit_reached, no_plan); a bar at `meterPct` where something bounds it; and every line in tafs cloud's words.
 */
@Serializable
data class BalanceNow(
  val state: String = OK,
  val why: String? = null,
  @SerialName("meter_pct") val meterPct: Int? = null,
  val words: String,
  val detail: String? = null,
  val warning: String? = null,
  val raise: BalanceRaise? = null,
  /** What the store may offer this person: Solo, packs, or neither. */
  val buy: kotlinx.serialization.json.JsonElement? = null,
  /** Whether Plan & usage shows the Credits panel: false only with no plan and no run lately. A tafs cloud without it: shown. */
  @SerialName("credits_panel") val creditsPanel: Boolean = true,
) {
  val waiting: Boolean get() = state == WAITING

  /** Whether `buy` offers [what] (`solo` or `packs`): true, or an offer named under it. */
  fun offers(what: String): Boolean {
    val offer = (buy as? kotlinx.serialization.json.JsonObject)?.get(what) ?: return false
    if (offer is kotlinx.serialization.json.JsonNull) return false
    return (offer as? kotlinx.serialization.json.JsonPrimitive)?.let { it.isString || it.content == "true" } ?: true
  }

  /**
   * The First month pack (`buy.first_month`, `{ready, words}`): null when not offered, else its state. `ready` true: it can be
   * bought. `ready` false: the pack shows with tafs cloud's `words` for why it waits, and no button.
   */
  val firstMonth: FirstMonth?
    get() {
      if (!offers(FIRST_MONTH)) return null
      val offer = (buy as? kotlinx.serialization.json.JsonObject)?.get(FIRST_MONTH) as? kotlinx.serialization.json.JsonObject
        ?: return FirstMonth(ready = true, words = null)
      val words = (offer["words"] as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content?.takeIf { it.isNotBlank() }
      val ready = (offer["ready"] as? kotlinx.serialization.json.JsonPrimitive)?.content == "true"
      return FirstMonth(ready = ready, words = words)
    }

  data class FirstMonth(val ready: Boolean, val words: String?)

  /** What Coach's help includes (`buy.coach`), tafs cloud's sentence for under the Solo offer; null when it sent none. */
  val coachIncluded: String?
    get() = ((buy as? kotlinx.serialization.json.JsonObject)?.get("coach") as? kotlinx.serialization.json.JsonPrimitive)
      ?.takeIf { it.isString }?.content?.takeIf { it.isNotBlank() }

  companion object {
    const val OK = "ok"
    const val WARNING = "warning"
    const val WAITING = "waiting"
    const val FIRST_MONTH = "first_month"
  }
}

/** `GET /v1/usage/balance`: the balance, Settings' Plan card line in its tone, and Home's line when the plan needs the person. */
@Serializable
data class Balance(
  val balance: BalanceNow,
  @SerialName("plan_line") val planLine: String,
  @SerialName("plan_tone") val planTone: String = BalanceNow.OK,
  @SerialName("home_line") val homeLine: String? = null,
)
