package bot.tafs.app.kiff

import bot.tafs.app.model.InstantAsString
import java.time.Instant
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// KIFF's usage read, for what the app reads of it beside tafs cloud's balance (docs/accounts.md#in-the-apps): the plan and its
// period, what can be bought through Google Play (the store), who bills the plan, and requests to the admins. Its other fields
// stay in KIFF's shape, inert, and the app ignores them.

@Serializable
data class UsagePeriod(
  @Serializable(with = InstantAsString::class) val start: Instant,
  @Serializable(with = InstantAsString::class) val end: Instant,
)

/** A pack of credits for sale, which never expire: its line as KIFF writes it, its credits, and its product in each store. */
@Serializable
data class StorePack(
  val id: String,
  val name: String,
  val line: String = "",
  val credits: Int = 0,
  @SerialName("apple_product") val appleProduct: String? = null,
  /** Google Play's product; absent until KIFF records Play purchases, and then nothing is offered on Android. */
  @SerialName("google_product") val googleProduct: String? = null,
  /** Bought once per account (the First month pack): shown beside Solo where `buy.first_month` says, never with the packs. */
  val once: Boolean = false,
)

/**
 * What can be bought for the account, as KIFF says: Solo and the packs, each by its store's product, and the account's token,
 * which every purchase carries so KIFF knows whose it is (Play's `obfuscatedAccountId`).
 */
@Serializable
data class UsageStore(
  @SerialName("app_account_token") val appAccountToken: String? = null,
  @SerialName("solo_product") val soloProduct: String? = null,
  @SerialName("google_solo_product") val googleSoloProduct: String? = null,
  val packs: List<StorePack> = emptyList(),
  /** KIFF's Solo plans (`store.plans`, contracts/kiff-usage-plans.json), kept as sent and read leniently ([planRows]). */
  val plans: kotlinx.serialization.json.JsonElement? = null,
  /** KIFF's lines beside the plans: that unused monthly credits end with the month, and where a plan another store bills is changed. */
  @SerialName("plans_words") val plansWords: kotlinx.serialization.json.JsonElement? = null,
) {
  /**
   * The plans as KIFF lists them, in its order, read leniently: a row that doesn't read (no id, name or line) is left out, never the
   * store. Each word goes through `visible`, and `current` is KIFF's own mark.
   */
  val planRows: List<StorePlan>
    get() = (plans as? kotlinx.serialization.json.JsonArray).orEmpty().mapNotNull { e ->
      val o = e as? kotlinx.serialization.json.JsonObject ?: return@mapNotNull null
      fun str(k: String) = (o[k] as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content
        ?.let { KiffMapping.visible(it).trim() }?.takeIf { it.isNotEmpty() }
      StorePlan(
        id = str("id") ?: return@mapNotNull null,
        name = str("name") ?: return@mapNotNull null,
        line = str("line") ?: return@mapNotNull null,
        current = (o["current"] as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { !it.isString }?.content == "true",
        changeNote = str("change_note"),
        googleProduct = str("google_product"),
        change = str("change"),
        googleReplacement = str("google_replacement"),
      )
    }

  /**
   * The plans to show: only when KIFF lists more than Solo (its tiers are on), marks exactly one as the account's, and names each
   * once. Otherwise none, so with the tiers off, no plan or a Company plan, Usage reads as it did before tiers.
   */
  val tiers: List<StorePlan>
    get() = planRows.takeIf { rows -> rows.size > 1 && rows.count { it.current } == 1 && rows.map { it.id }.toSet().size == rows.size } ?: emptyList()

  /**
   * The plans to choose from with no plan yet: more than Solo, none marked, each named once. Shown only where the balance offers
   * the tiers (`buy.tiers`), so an account on another plan never sees them as a choice.
   */
  val choices: List<StorePlan>
    get() = planRows.takeIf { rows -> rows.size > 1 && rows.none { it.current } && rows.map { it.id }.toSet().size == rows.size } ?: emptyList()

  private fun planWord(key: String): String? =
    ((plansWords as? kotlinx.serialization.json.JsonObject)?.get(key) as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content
      ?.let { KiffMapping.visible(it).trim() }?.takeIf { it.isNotEmpty() }

  /** "Unused monthly credits end with the month. Packs never expire.", in KIFF's words. */
  val noRollover: String? get() = planWord("no_rollover")

  /** Where a plan billed by a store is changed, in KIFF's words. */
  val billedElsewhere: String? get() = planWord("billed_elsewhere")

  /** The Play products KIFF names: none until KIFF records Play purchases. */
  val googleProducts: List<String>
    get() = (listOfNotNull(googleSoloProduct) + packs.mapNotNull { it.googleProduct } + planRows.mapNotNull { it.googleProduct }).distinct()

  /** The packs any time Solo runs, which never include the one bought once. */
  val repeatPacks: List<StorePack> get() = packs.filterNot { it.once }

  /** The First month pack, as KIFF lists it: absent once the account has bought it. */
  val firstMonthPack: StorePack? get() = packs.firstOrNull { it.once && it.googleProduct != null }
}

/**
 * Whether [plan] is bought here, the one rule the plan rows and [bot.tafs.app.app.AppModel.buyPlan] both follow: the balance offers
 * the tiers, to whoever manages billing; it isn't the current plan; Play sells its own `google_product` and lists it now; with no
 * plan, it isn't Solo, whose own button sits above with Solo's terms; and with a current plan, Google Play bills it and KIFF's
 * replacement mode is one this app knows. Otherwise the row only reads.
 */
internal fun planBuyable(plan: StorePlan, usage: Usage, managesBilling: Boolean, offersTiers: Boolean, listed: Set<String>): Boolean {
  if (!offersTiers || !managesBilling || plan.current) return false
  val product = plan.googleProduct ?: return false
  if (product !in listed) return false
  val store = usage.store ?: return false
  val hasCurrent = store.tiers.any { it.current }
  if (!hasCurrent) return product != store.googleSoloProduct && store.choices.any { it.id == plan.id }
  return usage.billing?.source == "google" && store.tiers.any { it.id == plan.id } && bot.tafs.app.billing.Replacement.mode(plan.googleReplacement) != null
}

/** One of KIFF's Solo plans as Usage draws it: KIFF's name and line, the one the account is on, and what a change to it does. */
data class StorePlan(
  val id: String,
  val name: String,
  val line: String,
  val current: Boolean,
  val changeNote: String?,
  /** Its Google Play product: none where Play doesn't sell it, and then it's never bought here. */
  val googleProduct: String? = null,
  /** "upgrade" or "downgrade" from the current plan, as KIFF says; none on the current plan and with no plan. */
  val change: String? = null,
  /** The Play replacement mode for that change, exactly as KIFF sends it. */
  val googleReplacement: String? = null,
)

/** Who bills the plan: "apple", "google", "stripe" (KIFF), "contract", or empty when none does. */
@Serializable
data class UsageBilling(val source: String = "")

/** KIFF's usage read: the plan (`solo`, `team` for Company, `company` for an agreement, `internal`), its period, and the rest. */
@Serializable
data class Usage(
  val plan: String = "",
  val period: UsagePeriod? = null,
  val billing: UsageBilling? = null,
  val store: UsageStore? = null,
  /** Requests to the admins: this person's own, newest first; for someone who manages billing, everyone's. */
  val requests: List<PackRequest>? = null,
)

/** A halt of one taf or of the whole account, as tafs cloud reads it from kiff/agents, KIFF and planque. */
@Serializable
data class Halt(
  /** running, halting or halted: halted only once all three hold it. A state this app doesn't know reads as halting. */
  val state: String = RUNNING,
  @SerialName("halted_at") @Serializable(with = InstantAsString::class) val haltedAt: Instant? = null,
  /** kiff/agents holds it: no run starts. */
  val runtime: Boolean = false,
  /** KIFF's gateway holds it: it refuses the calls. */
  val kiff: Boolean = false,
  /** planque holds it: it sends nothing to the vendor. */
  val planque: Boolean = false,
  /** Halted because the whole account is, not on its own. */
  val account: Boolean = false,
  /** How many runs this halt stopped. */
  val stopped: Int? = null,
) {
  val running: Boolean get() = state == RUNNING
  val halted: Boolean get() = state == HALTED
  val halting: Boolean get() = !running && !halted

  companion object {
    const val RUNNING = "running"
    const val HALTED = "halted"
    val Running = Halt()
  }
}

@Serializable
internal data class HaltResponse(
  val halt: Halt,
  /** Halt all's ⓘ sheet (the account's halt only), as served: read apart, so one that isn't whole takes nothing with it. */
  val sheet: kotlinx.serialization.json.JsonElement? = null,
  /** Resume's line on what runs first once it's resumed, in tafs cloud's words, only when something waits. */
  @kotlinx.serialization.SerialName("held_line") val heldLine: String? = null,
)

/**
 * Halt all's words from tafs cloud (`GET /v1/halt`): its ⓘ sheet, only when served whole, and Resume's line on what runs first,
 * only when something waits. Neither is ever the app's own; with none, nothing is drawn.
 */
data class HaltAllWords(val sheet: SettingSheet? = null, val heldLine: String? = null) {
  internal companion object {
    fun of(read: HaltResponse): HaltAllWords =
      HaltAllWords(SettingSheet.read(read.sheet), read.heldLine?.trim()?.takeIf { it.isNotEmpty() })
  }
}

/** tafs cloud's answer to a payment's report: when KIFF first kept it, and the taf's halt as `GET /v1/tafs/{id}/halt` reads it. */
@kotlinx.serialization.Serializable
data class PaymentReport(@kotlinx.serialization.SerialName("reported_at") val reportedAt: String, val taf: String? = null, val halt: Halt)

/** What deleting the account in tafs cloud did (kiff/tafs#185): done, or the step that failed, which asking again goes on from. */
@Serializable
data class AccountDeletion(val done: Boolean = false, val failed: String? = null)

/**
 * A request to the account's admins (docs/accounts.md#the-balance): for a raise of the spend limit on Company, which a raise
 * answers, or for a pack on Solo, which an admin approves by buying it. Either can be declined with a note.
 */
@Serializable
data class PackRequest(
  val id: String,
  @SerialName("asked_by") val askedBy: String,
  /** `raise` or `pack`; a request from before kinds is for a pack. */
  val kind: String = PACK,
  /** The pack asked for; none on a raise. */
  val pack: String? = null,
  val reason: String = "",
  /** open, approved, declined, withdrawn or expired. */
  val status: String,
  @SerialName("created_at") @Serializable(with = InstantAsString::class) val createdAt: Instant,
  @SerialName("expires_at") @Serializable(with = InstantAsString::class) val expiresAt: Instant,
  val note: String? = null,
) {
  val isRaise: Boolean get() = kind == RAISE

  companion object {
    const val RAISE = "raise"
    const val PACK = "pack"
  }
}


