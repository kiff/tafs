package bot.tafs.app.kiff

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

// What KIFF sells this account on Google Play, and where the account stands on getting tafs ready (docs/accounts.md, "The
// offering"; docs/android-app.md, "Get tafs ready"). Both are drawn as sent: the app decides nothing about what's on sale, who
// may buy it, a plan's change or a step being done. Prices are never here: Play's own local price fills each button.

/**
 * KIFF's `GET /v1/offering?channel=google` (contracts/kiff-offering-google.json): the items on sale here in display order, plans
 * first, then packs; who bills the current plan ([billedBy]), where a person manages it ([manageUrl], only when this store bills
 * it); and KIFF's own lines. With nothing on sale, [items] is empty and [words].none says so.
 */
@Serializable
data class Offering(
  val channel: String = "",
  val store: String = "",
  /** The buyer's country KIFF decided the words for, as the app sent it (display only); absent when none was sent. */
  val country: String? = null,
  val items: List<OfferItem> = emptyList(),
  /** "google", "apple", "stripe" or "contract" when a plan is billed; absent with no plan. */
  @SerialName("billed_by") val billedBy: String? = null,
  @SerialName("manage_url") val manageUrl: String? = null,
  val words: OfferingWords = OfferingWords(),
) {
  /** The plans, in KIFF's order. */
  val plans: List<OfferItem> get() = items.filter { it.kind == OfferItem.PLAN }

  /** The packs of credits, in KIFF's order. */
  val packs: List<OfferItem> get() = items.filter { it.kind == OfferItem.PACK }

  /** The plan a picker opens on: the one KIFF features, else the first KIFF lists (as iOS's `Offering.opening`). Never a guess of the app's own. */
  val opening: OfferItem? get() = plans.firstOrNull { it.featured } ?: plans.firstOrNull()

  /**
   * Whether buying [item] replaces a plan the account has, rather than starting one: KIFF names what changing to it does
   * ([OfferItem.change]), bills the plan on Google Play, or marks a plan current. Then Play's purchase must replace that plan's
   * subscription, never start a second one beside it.
   */
  fun replaces(item: OfferItem): Boolean =
    item.kind == OfferItem.PLAN && (item.change != null || billedBy == "google" || plans.any { it.current })

  /**
   * Whether a card may draw Choose for [item]: KIFF's `buy`, not the plan the account is on, KIFF's product; for a plan, no other
   * store billing the account's plan (packs stay, as KIFF sells them on top of any Solo plan); and where it replaces a plan, the current plan's product and a replacement mode this app knows. What the purchase
   * itself needs besides (Play's price, Play's token for the old subscription) is checked when it's tapped.
   */
  fun buyable(item: OfferItem): Boolean {
    if (!item.buy || item.current || item.product == null) return false
    if (item.kind == OfferItem.PLAN && billedElsewhere) return false
    return !replaces(item) ||
      (bot.tafs.app.billing.Replacement.mode(item.googleReplacement) != null && plans.firstOrNull { it.current }?.product != null)
  }

  /**
   * Another store bills the account's plan (KIFF's `billed_by` isn't this one): no plan is bought here, whatever else the answer
   * says. Decided on `billed_by` alone, so an answer without KIFF's line still fails closed (vectors/offering-buy.json, rule 2);
   * the line, when sent, is what's drawn in the buttons' place.
   */
  val billedElsewhere: Boolean get() = billedBy != null && billedBy != store
}

/**
 * One item on sale, as KIFF words it: a plan ([kind] `plan`) with who it's for, its credits a month and the bar's share KIFF
 * computed ([barPct], against the largest plan listed), what's included, its badge, and on a plan change Play's replacement mode
 * in KIFF's word ([googleReplacement]); or a pack ([kind] `pack`). [buy] is KIFF's yes that this account may buy it here: without
 * it, no Buy is drawn. Every field that doesn't apply is absent.
 */
@Serializable
data class OfferItem(
  val id: String,
  val kind: String,
  val name: String,
  val credits: Long = 0,
  val line: String = "",
  val who: String? = null,
  @SerialName("who_key") val whoKey: String? = null,
  @SerialName("bar_pct") val barPct: Int? = null,
  val included: List<String> = emptyList(),
  /** This channel's product: Play's product id here. */
  val product: String? = null,
  val current: Boolean = false,
  /** "upgrade" or "downgrade" from the current plan, as KIFF says. */
  val change: String? = null,
  @SerialName("change_note") val changeNote: String? = null,
  @SerialName("google_replacement") val googleReplacement: String? = null,
  /** The store has scheduled the account's move to this plan at its renewal (a downgrade chosen in the period): KIFF's mark. */
  val scheduled: Boolean = false,
  /** KIFF's line for a [scheduled] plan, drawn in the button's place as sent. */
  @SerialName("scheduled_line") val scheduledLine: String? = null,
  val badge: String? = null,
  @SerialName("badge_key") val badgeKey: String? = null,
  val featured: Boolean = false,
  val buy: Boolean = false,
  /** A pack an account buys once (the First month pack). */
  val once: Boolean = false,
) {
  companion object {
    const val PLAN = "plan"
    const val PACK = "pack"
  }
}

/** KIFF's lines for the picker, in the reader's language: each absent when it doesn't apply. */
@Serializable
data class OfferingWords(
  /** This store's own renewal line, under a plan's button. */
  val renews: String? = null,
  /** Drawn instead of any Buy when nothing is on sale here. */
  val none: String? = null,
  /** Where a plan another channel bills is changed. */
  @SerialName("billed_elsewhere") val billedElsewhere: String? = null,
  @SerialName("packs_title") val packsTitle: String? = null,
  @SerialName("packs_sub") val packsSub: String? = null,
  /** Beside a plan's price: "a month, VAT included" only where KIFF says this channel's price includes VAT, else "a month". */
  @SerialName("per_month") val perMonth: String? = null,
) {
  companion object {
    /** The query for this phone's offering: Google Play, and Play's billing country when it gave a two-letter one. */
    fun path(country: String?): String =
      "/v1/offering?channel=google" + (country?.takeIf { Regex("^[A-Z]{2}$").matches(it) }?.let { "&country=$it" } ?: "")
  }
}

/**
 * tafs cloud's `GET /v1/ready` (contracts/tafs-ready.json): the "Get tafs ready" steps in the server's order, each `done`, `todo`
 * or `unknown` (a source tafs cloud couldn't read), the optional ones marked. The app draws [shown]: the steps it knows, an unknown
 * state as to do, and counts what's done itself; [left] is tafs cloud's hint only.
 */
@Serializable
data class Ready(val steps: List<ReadyStep> = emptyList(), val left: Int? = null) {
  /**
   * The steps this app draws, in tafs cloud's order: an id it doesn't know is left out, never guessed at, and each id once, the
   * first tafs cloud lists (vectors/ready-read.json's "A repeated id"), so a repeat never counts twice in "N of 5", as on the
   * iPhone, iPad, Mac, Windows and Linux.
   */
  val shown: List<ReadyStep> get() = steps.filter { it.id in ReadyStep.KNOWN }.distinctBy { it.id }

  /** The required steps shown. */
  val required: List<ReadyStep> get() = shown.filter { !it.optional }

  /** Required steps done, of those shown: "N of M done". Unknown counts as not done. */
  val done: Int get() = required.count { it.done }

  /** Every required step shown is done: the checklist leaves Home. */
  val complete: Boolean get() = required.isNotEmpty() && required.all { it.done }

  companion object {
    /**
     * tafs cloud's answer, read step by step (vectors/ready-read.json): a step that isn't an object with a string `id` is left out
     * on its own, never taking the others with it. An answer with no checklist to read (no object, no `steps`, or `steps` that
     * aren't a list) is null: a failed read, as the reference walk and the desktops have it, so Home keeps what it showed.
     */
    fun read(answer: JsonElement): Ready? {
      val o = answer as? JsonObject ?: return null
      val list = o["steps"] ?: return null
      val steps = (list as? JsonArray ?: return null).mapNotNull { s ->
        val step = s as? JsonObject ?: return@mapNotNull null
        val id = (step["id"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return@mapNotNull null
        val state = (step["state"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: ReadyStep.UNKNOWN
        val optional = (step["optional"] as? JsonPrimitive)?.takeIf { !it.isString }?.content == "true"
        ReadyStep(id, state, optional)
      }
      val left = (o["left"] as? JsonPrimitive)?.takeIf { !it.isString }?.content?.toIntOrNull()
      return Ready(steps, left)
    }
  }
}

@Serializable
data class ReadyStep(val id: String, val state: String = UNKNOWN, val optional: Boolean = false) {
  /** Only tafs cloud's `done` is done: `unknown` is drawn as to do, so nothing is ticked on a guess. */
  val done: Boolean get() = state == DONE

  companion object {
    const val DONE = "done"
    const val TODO = "todo"
    const val UNKNOWN = "unknown"
    /** The steps this app draws: the five required, then Chrome, the computer and the watch. */
    val KNOWN = listOf("plan", "alerts", "app", "job", "card", "chrome", "computer", "watch")
  }
}
