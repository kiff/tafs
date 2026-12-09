package bot.tafs.app.billing

import bot.tafs.app.model.Words
import bot.tafs.app.kiff.KiffError
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update

/** A product as the app shows it: its name and the price Google Play gives, and, for Solo, its terms. */
data class StoreProduct(
  val id: String,
  val name: String,
  /** Play's price, in the person's currency ("$4.99"). */
  val price: String,
  /** Solo only: how long a period is ("month"), and its free trial ("1 week") when this person can have it. */
  val period: String? = null,
  val freeTrial: String? = null,
  /** Play's paid price in millionths of [currency] (its priceAmountMicros), for the per-1,000 line; null where Play gave none. */
  val micros: Long? = null,
  /** Play's ISO 4217 code for [price]. */
  val currency: String? = null,
)

/** A purchase Google Play reported: its token, which KIFF verifies, and finishing it once KIFF has recorded it. */
class StorePurchase(
  val productId: String,
  val token: String,
  /** Done once KIFF has it: a pack is consumed, so it can be bought again; Solo needs nothing more. */
  val finish: suspend () -> Unit,
  /**
   * Kept for the account it was bought for, not consumed: Play's acknowledgement only, so Play doesn't refund it after three days
   * unacknowledged, and it stays owned, where that account's Restore and KIFF can still find it.
   */
  val keep: suspend () -> Unit = {},
  /** A plan (Play's subscription), not credits: what a line about this purchase names. */
  val subscription: Boolean = false,
)

/** How a purchase ended. */
sealed interface PurchaseOutcome {
  /** Bought and recorded by KIFF. */
  data object Done : PurchaseOutcome
  data object Cancelled : PurchaseOutcome
  /** Waiting on something outside the app (a payment that clears later): it arrives later. */
  data object Pending : PurchaseOutcome
  /** A change of plan Play makes at the next renewal (a downgrade): nothing more is bought now; KIFF hears of it from Play. */
  data object Scheduled : PurchaseOutcome
  /** Bought, but KIFF hasn't recorded it yet: it's sent again at the next launch. */
  data class NotRecorded(val why: String) : PurchaseOutcome
  /** KIFF refused it for good, such as a test purchase on a real account: finished, with nothing added. */
  data class NotAdded(val why: String) : PurchaseOutcome
  /** KIFF can't add it, and a retry won't change that, though the person paid: kept unfinished for support. */
  data class NeedsSupport(val why: String) : PurchaseOutcome
  /** Google Play couldn't sell it. */
  data class Failed(val why: String) : PurchaseOutcome
  /** Restore found nothing unfinished on this Google account: nothing came back. */
  data object NothingToRestore : PurchaseOutcome
  /**
   * Play answered the purchase without confirming it (no purchase of this product in its answer, or one in a state it doesn't
   * name), and holds none of it unfinished either: nothing was sent to KIFF. Said, with Restore purchases, never read as a cancel.
   */
  data object NotConfirmed : PurchaseOutcome
}

/** Whether Restore purchases is offered beside the line this outcome says: what was bought may still come in from Play. */
val PurchaseOutcome.offersRestore: Boolean get() = this is PurchaseOutcome.NotRecorded || this == PurchaseOutcome.NotConfirmed

/** Google Play, as the app uses it. [PlayBillingStore] is the Billing Library's; tests use their own. */
interface PlayStore {
  suspend fun products(ids: List<String>): List<StoreProduct>
  /**
   * Buys a product for the account [accountToken] names. Null when cancelled or pending; which, [Bought.pending] says. With
   * [change], it replaces the subscription [PlanChange.oldToken] names, in the replacement mode KIFF sent (a change of plan).
   */
  suspend fun purchase(id: String, accountToken: String, change: PlanChange? = null): Bought

  /**
   * The purchase token of this Google account's current subscription to [productId], bought for the account [accountToken]
   * names (Play's `obfuscatedAccountId`): the only token a change of plan replaces. None when Play lists no such purchase.
   */
  suspend fun currentSubscription(productId: String, accountToken: String): String? = null

  /** Play's billing country for this Google account (ISO 3166-1 alpha-2), for KIFF's words; null when Play doesn't say. */
  suspend fun country(): String? = null
  /** Purchases Play reports while the app runs: one that cleared later, renewals, purchases made on another device. */
  val updates: Flow<StorePurchase>
  /** Purchases not finished yet, such as one KIFF didn't record before the app closed: also what Restore brings back. */
  suspend fun unfinished(): List<StorePurchase>

  /**
   * What Play answered: the purchase, or none. [unconfirmed]: Play answered OK without confirming a purchase of this product,
   * unlike a cancel, which is none with nothing else said.
   */
  data class Bought(val purchase: StorePurchase?, val pending: Boolean = false, val scheduled: Boolean = false, val unconfirmed: Boolean = false)
}

/** A change of plan: the current subscription's token, and the replacement mode, Play's own constant for KIFF's word. */
data class PlanChange(val oldToken: String, val mode: Int)

/**
 * KIFF's `google_replacement` as Play's replacement mode, one to one: `charge_full_price` (a full new paid period now) and
 * `deferred` (at the next renewal). Any other word, or none, is no mode: then no change is offered, never a default.
 */
object Replacement {
  fun mode(kiff: String?): Int? = when (kiff) {
    "charge_full_price" -> com.android.billingclient.api.BillingFlowParams.SubscriptionUpdateParams.ReplacementMode.CHARGE_FULL_PRICE
    "deferred" -> com.android.billingclient.api.BillingFlowParams.SubscriptionUpdateParams.ReplacementMode.DEFERRED
    else -> null
  }
}

/**
 * Buying Solo and task packs in the app, through Google Play (docs/accounts.md), as iOS's `Purchases` does through the App Store.
 *
 * Every purchase carries the account's token, read from KIFF, so KIFF knows which account it is for. Each purchase, whether
 * made here, reported later or restored, is sent to KIFF, and finished only after KIFF has recorded it: one that isn't recorded
 * stays with Play and is sent again at the next launch.
 */
class Purchases(private val store: PlayStore) {
  private val _products = MutableStateFlow<Map<String, StoreProduct>>(emptyMap())
  val products: StateFlow<Map<String, StoreProduct>> = _products
  private val _buying = MutableStateFlow<String?>(null)
  val buying: StateFlow<String?> = _buying

  /** Sends a purchase (its product, its token) to KIFF, with the request it answers. */
  var record: (suspend (String, String, String?) -> Unit)? = null
  /** Called once KIFF has recorded a purchase, so the screens read the account again. */
  var recorded: (suspend () -> Unit)? = null

  val updates: Flow<StorePurchase> get() = store.updates

  /** Whether Play has been asked yet, and why its last answer failed: null once it answered. */
  private val _loaded = MutableStateFlow(false)
  val loaded: StateFlow<Boolean> = _loaded
  private val _loadFailed = MutableStateFlow<String?>(null)
  val loadFailed: StateFlow<String?> = _loadFailed

  /** Play's billing country for this Google account, for KIFF's words only; null when Play doesn't say. */
  suspend fun country(): String? = store.country()

  /** Reads the products' names and prices from Play. */
  suspend fun load(ids: List<String>) {
    if (ids.isEmpty()) return
    // Read again each time, never kept from an earlier read: what Play offers changes with the Google account and its history
    // (a trial used, the Play Store switched to another account). Unreadable: what was read before stays, and why is kept.
    val read = try {
      store.products(ids)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      _loadFailed.value = e.message ?: PLAY_CANT_SELL
      _loaded.value = true
      return
    }
    // A product Play doesn't list now isn't offered.
    _products.update { it - ids.toSet() + read.associateBy { p -> p.id } }
    _loadFailed.value = null
    _loaded.value = true
  }

  /** Buys a product for the account, answering a member's request when there is one. */
  suspend fun buy(id: String, accountToken: String, requestId: String? = null, change: PlanChange? = null): PurchaseOutcome {
    _buying.value = id
    try {
      val bought = store.purchase(id, accountToken, change)
      if (bought.scheduled) return PurchaseOutcome.Scheduled
      if (bought.unconfirmed && bought.purchase == null) return unconfirmed(id, requestId)
      val purchase = bought.purchase ?: return if (bought.pending) PurchaseOutcome.Pending else PurchaseOutcome.Cancelled
      return deliver(purchase, requestId)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      return PurchaseOutcome.Failed(e.message ?: Words.Billing.playCouldntSell)
    } finally {
      _buying.value = null
    }
  }

  /**
   * Play said OK without confirming the purchase: what it holds unfinished of this product goes to KIFF, as a purchase Play says
   * is owned already does. None held, or Play not saying: [PurchaseOutcome.NotConfirmed].
   */
  private suspend fun unconfirmed(id: String, requestId: String?): PurchaseOutcome {
    val held = try {
      store.unfinished().firstOrNull { it.productId == id }
    } catch (e: CancellationException) {
      throw e
    } catch (_: Exception) {
      null
    }
    return held?.let { deliver(it, requestId) } ?: PurchaseOutcome.NotConfirmed
  }

  /** This account's current subscription to [productId], as Play lists it: none when Play lists none, or couldn't say. */
  suspend fun currentSubscription(productId: String, accountToken: String): String? = try {
    store.currentSubscription(productId, accountToken)
  } catch (e: CancellationException) {
    throw e
  } catch (_: Exception) {
    null
  }

  /** Sends the purchases not finished yet: once signed in, at each launch and sign-in. */
  suspend fun sendUnfinished() {
    for (p in store.unfinished()) deliver(p, null)
  }

  /** Whether this Google account has a purchase not finished yet: null when Play couldn't say. */
  suspend fun anyUnfinished(): Boolean? = try {
    store.unfinished().isNotEmpty()
  } catch (e: CancellationException) {
    throw e
  } catch (_: Exception) {
    null
  }

  /** Brings back this Google account's purchases not finished yet, and sends each to KIFF: the worst outcome is said. */
  suspend fun restore(): PurchaseOutcome {
    val list = try {
      store.unfinished()
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      return PurchaseOutcome.Failed(e.message ?: Words.Billing.playCouldntRead)
    }
    if (list.isEmpty()) return PurchaseOutcome.NothingToRestore
    var outcome: PurchaseOutcome = PurchaseOutcome.Done
    for (p in list) {
      when (val o = deliver(p, null)) {
        is PurchaseOutcome.NeedsSupport -> outcome = o
        is PurchaseOutcome.NotRecorded -> if (outcome !is PurchaseOutcome.NeedsSupport) outcome = o
        is PurchaseOutcome.NotAdded -> if (outcome == PurchaseOutcome.Done) outcome = o
        else -> Unit
      }
    }
    return outcome
  }

  /** Sends a purchase to KIFF and finishes it once KIFF recorded it. */
  suspend fun deliver(p: StorePurchase, requestId: String?): PurchaseOutcome {
    val record = record ?: return PurchaseOutcome.NotRecorded(Words.Billing.notSignedIn)
    try {
      record(p.productId, p.token, requestId)
    } catch (e: CancellationException) {
      throw e
    } catch (e: KiffError.Server) {
      val code = e.message
      return when {
        // A test purchase (license testers) on an account that takes only real ones: KIFF adds nothing, now or on a retry,
        // so it's finished.
        e.status == 403 && code == "test_purchase" -> { p.finish(); PurchaseOutcome.NotAdded(if (p.subscription) TEST_PURCHASE_PLAN else TEST_PURCHASE) }
        // Another tafs account's purchase on this Google account: that account gets it from Play's own notice, and KIFF
        // reconciles it if the notice never comes. It's never finished here, so a pack isn't consumed on a phone signed in to
        // another account: it stays with Play, owned, where Restore and KIFF can still find it.
        // Acknowledged (kept), so Play doesn't refund it after three days; a failed acknowledgement is tried again on the next
        // Restore or launch, which find it still unfinished.
        e.status == 403 && code == "not_this_account" -> {
          try {
            p.keep()
          } catch (c: CancellationException) {
            throw c
          } catch (_: Exception) {
          }
          PurchaseOutcome.NotAdded(ANOTHER_ACCOUNT)
        }
        // Paid for, but KIFF can't add it, and a retry won't change that: kept for support.
        (e.status == 409 && code == "billed_elsewhere") || (e.status == 422 && code == "unknown_product") -> PurchaseOutcome.NeedsSupport(CONTACT_SUPPORT)
        else -> PurchaseOutcome.NotRecorded(e.message ?: Words.Error.kiffAnswered(status = e.status.toString()))
      }
    } catch (e: Exception) {
      return PurchaseOutcome.NotRecorded(e.message ?: e.javaClass.simpleName)
    }
    p.finish()
    recorded?.invoke()
    return PurchaseOutcome.Done
  }

  companion object {
    val TEST_PURCHASE: String get() = Words.Billing.testPurchaseCredits
    /** A test purchase of a plan: its line names the plan, not credits. */
    val TEST_PURCHASE_PLAN: String get() = Words.Billing.testPurchasePlan
    /** Play couldn't be read just now: no network, or its service down. Not "doesn't sell this". */
    val PLAY_UNREACHABLE: String get() = Words.Billing.playUnreachable
    /** Play answered, but sells none of it to this app on this phone (Play billing off here, or nothing listed for this account). */
    val PLAY_CANT_SELL: String get() = Words.Billing.playCantSell

    /**
     * The line the Buy panel says when Play lists nothing it offers: null while Play hasn't been asked, or once it lists one.
     * Why Play's read failed when it did, else that Play can't sell here.
     */
    fun buyNote(offered: List<String>, listed: Set<String>, loaded: Boolean, failed: String?): String? =
      if (!loaded || offered.isEmpty() || offered.any { it in listed }) null else failed ?: PLAY_CANT_SELL
    val ANOTHER_ACCOUNT: String get() = Words.Billing.anotherAccount
    val CONTACT_SUPPORT: String get() = Words.Billing.contactSupport
    /** Play's own page for this Google account's subscriptions. */
    const val MANAGE_SUBSCRIPTIONS = "https://play.google.com/store/account/subscriptions"
  }
}

/** No Google Play: the sample, tests that don't buy, and a build with Play Billing off. */
object NoPlayStore : PlayStore {
  override suspend fun products(ids: List<String>): List<StoreProduct> = emptyList()
  override suspend fun purchase(id: String, accountToken: String, change: PlanChange?): PlayStore.Bought = PlayStore.Bought(null)
  override val updates: Flow<StorePurchase> = kotlinx.coroutines.flow.emptyFlow()
  override suspend fun unfinished(): List<StorePurchase> = emptyList()
}
