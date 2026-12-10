package bot.tafs.app.billing

import bot.tafs.app.model.Words
import android.app.Activity
import android.content.Context
import com.android.billingclient.api.AcknowledgePurchaseParams
import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingFlowParams
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.ConsumeParams
import com.android.billingclient.api.GetBillingConfigParams
import com.android.billingclient.api.PendingPurchasesParams
import com.android.billingclient.api.ProductDetails
import com.android.billingclient.api.Purchase
import com.android.billingclient.api.PurchasesUpdatedListener
import com.android.billingclient.api.QueryProductDetailsParams
import com.android.billingclient.api.QueryPurchasesParams
import com.android.billingclient.api.acknowledgePurchase
import com.android.billingclient.api.consumePurchase
import com.android.billingclient.api.queryProductDetails
import com.android.billingclient.api.queryPurchasesAsync
import java.lang.ref.WeakReference
import kotlin.coroutines.resume
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.suspendCancellableCoroutine

/**
 * Google Play through its Billing Library. Solo is a subscription; packs are one-time products, consumed once KIFF has
 * recorded them so they can be bought again. KIFF acknowledges each purchase itself (KIFF's side: tracked privately). The purchase sheet
 * shows on the activity that's on screen, which attaches itself.
 */
class PlayBillingStore(context: Context) : PlayStore {
  private var activity = WeakReference<Activity>(null)
  private var waiting: CompletableDeferred<Pair<BillingResult, List<Purchase>?>>? = null
  private val details = mutableMapOf<String, ProductDetails>()
  private val reported = MutableSharedFlow<StorePurchase>(extraBufferCapacity = 16, onBufferOverflow = BufferOverflow.DROP_OLDEST)

  private val listener = PurchasesUpdatedListener { result, purchases ->
    val asked = waiting
    if (asked != null && !asked.isCompleted) {
      asked.complete(result to purchases)
    } else {
      // Not from a purchase made here just now: one that cleared later, or made on another device.
      purchases.orEmpty().filter { it.purchaseState == Purchase.PurchaseState.PURCHASED }.forEach { reported.tryEmit(it.asStorePurchase()) }
    }
  }

  private val client: BillingClient = BillingClient.newBuilder(context.applicationContext)
    .setListener(listener)
    .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
    .build()

  fun attach(activity: Activity) {
    this.activity = WeakReference(activity)
  }

  override val updates: Flow<StorePurchase> = reported

  private suspend fun connected() {
    if (client.isReady) return
    val result = suspendCancellableCoroutine { cont ->
      client.startConnection(object : BillingClientStateListener {
        override fun onBillingSetupFinished(result: BillingResult) {
          if (cont.isActive) cont.resume(result)
        }

        override fun onBillingServiceDisconnected() = Unit
      })
    }
    if (result.responseCode != BillingClient.BillingResponseCode.OK) {
      throw IllegalStateException(failure(result))
    }
  }

  override suspend fun country(): String? = try {
    connected()
    suspendCancellableCoroutine { cont ->
      client.getBillingConfigAsync(GetBillingConfigParams.newBuilder().build()) { result, config ->
        if (cont.isActive) cont.resume(config?.countryCode?.takeIf { result.responseCode == BillingClient.BillingResponseCode.OK })
      }
    }
  } catch (e: CancellationException) {
    throw e
  } catch (_: Exception) {
    null
  }

  override suspend fun products(ids: List<String>): List<StoreProduct> {
    connected()
    val found = listOf(BillingClient.ProductType.SUBS, BillingClient.ProductType.INAPP).flatMap { type ->
      val params = QueryProductDetailsParams.newBuilder()
        .setProductList(ids.map { QueryProductDetailsParams.Product.newBuilder().setProductId(it).setProductType(type).build() })
        .build()
      val read = client.queryProductDetails(params)
      // Play not answering isn't Play not selling: said as unreachable, so the purchase says to try again.
      if (read.billingResult.responseCode != BillingClient.BillingResponseCode.OK) throw IllegalStateException(unreachableOr(read.billingResult))
      read.productDetailsList.orEmpty()
    }
    // What Play lists now, for this Google account: a product it no longer lists is forgotten, never sold from an older read.
    ids.forEach { details.remove(it) }
    found.forEach { details[it.productId] = it }
    return found.map { it.asStoreProduct() }
  }

  override suspend fun purchase(id: String, accountToken: String, change: PlanChange?): PlayStore.Bought {
    connected()
    // Read again just before: the offer sent is one Play gives this Google account now (its trial only while it can have it).
    products(listOf(id))
    val product = details[id] ?: throw IllegalStateException(Words.Billing.playDoesntSellThis)
    val on = activity.get() ?: throw IllegalStateException(Words.Billing.openTafsToBuy)
    val each = BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(product)
    product.offer()?.let { each.setOfferToken(it.offerToken) }
    val builder = BillingFlowParams.newBuilder()
      .setProductDetailsParamsList(listOf(each.build()))
      .setObfuscatedAccountId(accountToken)
    // A change of plan replaces the current subscription, in KIFF's mode: never a second subscription beside it.
    change?.let {
      builder.setSubscriptionUpdateParams(
        BillingFlowParams.SubscriptionUpdateParams.newBuilder().setOldPurchaseToken(it.oldToken).setSubscriptionReplacementMode(it.mode).build(),
      )
    }
    val params = builder.build()
    val answer = CompletableDeferred<Pair<BillingResult, List<Purchase>?>>()
    waiting = answer
    try {
      val launched = client.launchBillingFlow(on, params)
      if (launched.responseCode != BillingClient.BillingResponseCode.OK) throw IllegalStateException(launched.debugMessage.ifEmpty { Words.Billing.playCouldntOpen })
      val (result, purchases) = answer.await()
      return when (result.responseCode) {
        BillingClient.BillingResponseCode.OK ->
          answeredOk(id, purchases, deferred = change?.mode == BillingFlowParams.SubscriptionUpdateParams.ReplacementMode.DEFERRED) { it.asStorePurchase() }
        BillingClient.BillingResponseCode.USER_CANCELED -> PlayStore.Bought(null)
        // Bought already and not yet finished: it's among the unfinished, and is sent to KIFF from there.
        BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED -> PlayStore.Bought(unfinished().firstOrNull { it.productId == id })
        else -> throw IllegalStateException(result.debugMessage.ifEmpty { Words.Billing.playCouldntSellCode(code = result.responseCode.toString()) })
      }
    } finally {
      waiting = null
    }
  }

  override suspend fun currentSubscription(productId: String, accountToken: String): String? {
    connected()
    return client.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.SUBS).build()).purchasesList
      .firstOrNull {
        productId in it.products && it.purchaseState == Purchase.PurchaseState.PURCHASED &&
          it.accountIdentifiers?.obfuscatedAccountId == accountToken
      }?.purchaseToken
  }

  override suspend fun unfinished(): List<StorePurchase> {
    connected()
    val subs = held(BillingClient.ProductType.SUBS)
    val packs = held(BillingClient.ProductType.INAPP)
    // A pack still held is one KIFF hasn't recorded (it's consumed once it has); Solo, until KIFF has acknowledged it. Each
    // one's kind is the query that found it, not the product details read for the Buy screen (none on a cold Restore).
    return subs.filter { !it.isAcknowledged && it.purchaseState == Purchase.PurchaseState.PURCHASED }.map { it.asStorePurchase(subscription = true) } +
      packs.filter { it.purchaseState == Purchase.PurchaseState.PURCHASED }.map { it.asStorePurchase(subscription = false) }
  }

  /**
   * This Google account's purchases of one kind. A read Play didn't answer is an error, never an empty list: Restore says Play
   * couldn't be read rather than "nothing to restore", and one kind's failure doesn't hide behind the other's answer.
   */
  private suspend fun held(type: String): List<Purchase> {
    val answer = client.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(type).build())
    if (answer.billingResult.responseCode != BillingClient.BillingResponseCode.OK) throw IllegalStateException(unreachableOr(answer.billingResult))
    return answer.purchasesList
  }

  private fun Purchase.asStorePurchase(subscription: Boolean = details[products.first()]?.productType == BillingClient.ProductType.SUBS): StorePurchase {
    val acknowledged = isAcknowledged
    return purchaseOf(
      this,
      subscription,
      finish = {
        if (!subscription) {
          connected()
          client.consumePurchase(ConsumeParams.newBuilder().setPurchaseToken(purchaseToken).build())
        }
      },
      keep = {
        // A pack: acknowledged, never consumed, so Play keeps it owned and doesn't refund it after three days. Play's refusal is
        // an error, so the caller can try again on the next Restore. Never a subscription (acknowledgesWhenKept).
        if (acknowledgesWhenKept(subscription, acknowledged)) {
          connected()
          val r = client.acknowledgePurchase(AcknowledgePurchaseParams.newBuilder().setPurchaseToken(purchaseToken).build())
          if (r.responseCode != BillingClient.BillingResponseCode.OK) throw IllegalStateException(unreachableOr(r))
        }
      },
    )
  }

  private fun ProductDetails.asStoreProduct(): StoreProduct {
    oneTimePurchaseOfferDetails?.let { return StoreProduct(productId, name, it.formattedPrice, micros = it.priceAmountMicros, currency = it.priceCurrencyCode) }
    val phases = offer()?.pricingPhases?.pricingPhaseList.orEmpty()
    val paid = phases.lastOrNull()
    val trial = phases.firstOrNull { it.priceAmountMicros == 0L }
    return StoreProduct(
      productId, name, paid?.formattedPrice ?: "", period = paid?.billingPeriod?.let(::periodWords), freeTrial = trial?.billingPeriod?.let(::lengthWords),
      micros = paid?.priceAmountMicros?.takeIf { it > 0 }, currency = paid?.priceCurrencyCode,
    )
  }

  /**
   * The subscription offer shown and bought: the free trial when Play lists one for this account (it lists it only while the
   * account can have it), else the base plan. The same one for the words and the purchase, never just the first listed.
   */
  private fun ProductDetails.offer(): ProductDetails.SubscriptionOfferDetails? = subscriptionOfferDetails?.let { offers ->
    offers.firstOrNull { o -> o.pricingPhases.pricingPhaseList.any { it.priceAmountMicros == 0L } }
      ?: offers.firstOrNull { it.offerId == null }
      ?: offers.firstOrNull()
  }

  private fun unreachableOr(r: BillingResult): String =
    if (r.responseCode == BillingClient.BillingResponseCode.BILLING_UNAVAILABLE) Purchases.PLAY_CANT_SELL
    else if (unreachable(r.responseCode)) Purchases.PLAY_UNREACHABLE else r.debugMessage.ifEmpty { Purchases.PLAY_UNREACHABLE }

  /** Why Play couldn't be set up: unreachable now, not selling here (billing off for this app on this phone), or Play's own words. */
  private fun failure(r: BillingResult): String = when {
    unreachable(r.responseCode) -> Purchases.PLAY_UNREACHABLE
    r.responseCode == BillingClient.BillingResponseCode.BILLING_UNAVAILABLE -> Purchases.PLAY_CANT_SELL
    else -> r.debugMessage.ifEmpty { Purchases.PLAY_CANT_SELL }
  }

  companion object {
    /**
     * A Play purchase as the app keeps it: its product, its token and its kind, a plan ([subscription]) or credits, which the
     * line for a refused test purchase names; with what finishing and keeping it do.
     */
    fun purchaseOf(p: Purchase, subscription: Boolean, finish: suspend () -> Unit, keep: suspend () -> Unit): StorePurchase =
      StorePurchase(p.products.first(), p.purchaseToken, finish = finish, keep = keep, subscription = subscription)

    /**
     * What Play's OK to a purchase of [id] says. A purchase of it, purchased: bought. Pending: it arrives later. None, on a
     * deferred change of plan: scheduled for the renewal. None otherwise, or one in a state Play doesn't name: unconfirmed, never
     * a cancel's empty answer, so the purchase looks for it among the unfinished and says so when it isn't there.
     */
    fun answeredOk(id: String, purchases: List<Purchase>?, deferred: Boolean, asStore: (Purchase) -> StorePurchase): PlayStore.Bought {
      val p = purchases.orEmpty().firstOrNull { id in it.products }
      // A deferred change takes effect at the next renewal: Play reports no purchase of the new plan now.
      if (p == null && deferred) return PlayStore.Bought(null, scheduled = true)
      return when (p?.purchaseState) {
        Purchase.PurchaseState.PURCHASED -> PlayStore.Bought(asStore(p))
        Purchase.PurchaseState.PENDING -> PlayStore.Bought(null, pending = true)
        else -> PlayStore.Bought(null, unconfirmed = true)
      }
    }

    /**
     * Whether keeping another account's purchase acknowledges it here: a pack not yet acknowledged, never a subscription. KIFF
     * acknowledges a subscription when it grants it; one it can't grant (its account deleted, say) stays unacknowledged, so
     * Play refunds it rather than renewing a plan nobody has.
     */
    fun acknowledgesWhenKept(subscription: Boolean, acknowledged: Boolean): Boolean = !subscription && !acknowledged

    /** Play's codes for not being reached now (no network, its service down, timed out or gone): worth trying again, unlike not selling. Billing 9 says a timeout as SERVICE_UNAVAILABLE. */
    fun unreachable(code: Int): Boolean = code in setOf(
      BillingClient.BillingResponseCode.NETWORK_ERROR,
      BillingClient.BillingResponseCode.SERVICE_UNAVAILABLE,
      BillingClient.BillingResponseCode.SERVICE_DISCONNECTED,
    )

    /** "P1M" → "month", as a price is said per period. */
    fun periodWords(iso: String): String = when (iso) {
      "P1W" -> Words.Usage.week
      "P1M" -> Words.Usage.month
      "P1Y" -> Words.Usage.year
      else -> lengthWords(iso)
    }

    /** "P1W" → "1 week", "P14D" → "14 days". */
    fun lengthWords(iso: String): String {
      val m = Regex("""P(\d+)([DWMY])""").matchEntire(iso) ?: return iso
      val n = m.groupValues[1].toInt()
      return when (m.groupValues[2]) {
        "D" -> Words.Billing.Length.days(count = n)
        "W" -> Words.Billing.Length.weeks(count = n)
        "M" -> Words.Billing.Length.months(count = n)
        else -> Words.Billing.Length.years(count = n)
      }
    }
  }
}
