package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.billing.PlayBillingStore
import bot.tafs.app.billing.PlayStore
import bot.tafs.app.billing.PurchaseOutcome
import bot.tafs.app.billing.Purchases
import bot.tafs.app.billing.StoreProduct
import bot.tafs.app.billing.StorePurchase
import bot.tafs.app.billing.offersRestore
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.KiffError
import bot.tafs.app.model.UsageWords
import java.time.Instant
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Google Play stands in as a fake: what it sells, what it reports, and which purchases were finished. */
class FakePlayStore : PlayStore {
  val finished = mutableListOf<String>()
  val kept = mutableListOf<String>()
  var bought: (String) -> PlayStore.Bought = { id -> PlayStore.Bought(made(id)) }
  var held = mutableListOf<StorePurchase>()
  val asked = mutableListOf<Pair<String, String>>()
  override val updates = MutableSharedFlow<StorePurchase>()

  fun made(id: String, token: String = "tok_$id") =
    StorePurchase(id, token, finish = { finished += token }, keep = { kept += token }, subscription = id.startsWith("solo"))

  /** What Play lists, read by read: each read counts in [reads]. */
  var listed: (List<String>) -> List<StoreProduct> = { ids -> ids.map { StoreProduct(it, it, "€4.99", period = if (it.startsWith("solo")) "month" else null) } }
  var reads = 0

  override suspend fun products(ids: List<String>): List<StoreProduct> {
    reads += 1
    return listed(ids)
  }
  /** The change each purchase asked Play for: none on a first purchase. */
  val changes = mutableListOf<bot.tafs.app.billing.PlanChange?>()
  override suspend fun purchase(id: String, accountToken: String, change: bot.tafs.app.billing.PlanChange?): PlayStore.Bought {
    asked += id to accountToken
    changes += change
    return bought(id)
  }
  /** Play's subscriptions, as (product, account token, purchase token); Play lists only the purchased ones. */
  var subscriptions = mutableListOf<Triple<String, String, String>>()
  val subscriptionAsks = mutableListOf<Pair<String, String>>()
  override suspend fun currentSubscription(productId: String, accountToken: String): String? {
    subscriptionAsks += productId to accountToken
    return subscriptions.firstOrNull { it.first == productId && it.second == accountToken }?.third
  }
  /** Play can't list what's unfinished. */
  var unfinishedFails = false
  override suspend fun unfinished(): List<StorePurchase> = if (unfinishedFails) throw IllegalStateException("Play didn't answer") else held.toList()
}

class PurchasesTest {
  private val play = FakePlayStore()
  private val purchases = Purchases(play)
  private val sent = mutableListOf<Triple<String, String, String?>>()

  private fun recording(fail: Exception? = null) {
    purchases.record = { product, token, request ->
      sent += Triple(product, token, request)
      fail?.let { throw it }
    }
  }

  // MARK: Purchases

  @Test fun playsOffersAreReadAgainEachTimeSoAUsedTrialIsntOffered() = runTest {
    play.listed = { ids -> ids.map { StoreProduct(it, "Solo", "€10.99", period = "month", freeTrial = "1 week") } }
    purchases.load(listOf("solo_monthly"))
    assertEquals("1 week", purchases.products.value["solo_monthly"]?.freeTrial)
    // The trial used, or the Play Store switched to an account that had it: Play no longer lists it.
    play.listed = { ids -> ids.map { StoreProduct(it, "Solo", "€10.99", period = "month") } }
    purchases.load(listOf("solo_monthly"))
    assertEquals(2, play.reads)
    assertNull(purchases.products.value["solo_monthly"]?.freeTrial)
    assertTrue(UsageWords.soloTerms("€10.99", "month", purchases.products.value["solo_monthly"]?.freeTrial).startsWith("€10.99 a month. "))
  }

  @Test fun aProductPlayNoLongerListsIsntOfferedAndAFailedReadKeepsTheLast() = runTest {
    purchases.load(listOf("pack_rayo", "pack_pico"))
    play.listed = { ids -> ids.filter { it != "pack_pico" }.map { StoreProduct(it, it, "€9.99") } }
    purchases.load(listOf("pack_rayo", "pack_pico"))
    assertEquals(setOf("pack_rayo"), purchases.products.value.keys)
    play.listed = { throw IllegalStateException("Play is unreachable") }
    purchases.load(listOf("pack_rayo"))
    assertEquals(setOf("pack_rayo"), purchases.products.value.keys)
  }

  @Test fun aFailedReadKeepsWhyAndTheNextAnswerClearsIt() = runTest {
    assertFalse("not asked yet", purchases.loaded.value)
    play.listed = { throw IllegalStateException(Purchases.PLAY_UNREACHABLE) }
    purchases.load(listOf("pack_rayo"))
    assertTrue(purchases.loaded.value)
    assertEquals(Purchases.PLAY_UNREACHABLE, purchases.loadFailed.value)
    play.listed = { ids -> ids.map { StoreProduct(it, it, "€9.99") } }
    purchases.load(listOf("pack_rayo"))
    assertNull(purchases.loadFailed.value)
  }

  @Test fun theBuyPanelSaysWhyWhenPlayListsNoneOfWhatsOffered() {
    val offered = listOf("solo_monthly", "pack_rayo")
    assertNull("before Play is asked, nothing is said", Purchases.buyNote(offered, emptySet(), loaded = false, failed = null))
    assertEquals(Purchases.PLAY_CANT_SELL, Purchases.buyNote(offered, emptySet(), loaded = true, failed = null))
    assertEquals(Purchases.PLAY_UNREACHABLE, Purchases.buyNote(offered, emptySet(), loaded = true, failed = Purchases.PLAY_UNREACHABLE))
    assertNull("one listed is enough", Purchases.buyNote(offered, setOf("pack_rayo"), loaded = true, failed = null))
    assertNull("nothing offered, nothing to say", Purchases.buyNote(emptyList(), emptySet(), loaded = true, failed = null))
  }

  @Test fun aPurchaseIsFinishedOnlyOnceKiffRecordedIt() = runTest {
    recording()
    var told = 0
    purchases.recorded = { told += 1 }
    assertEquals(PurchaseOutcome.Done, purchases.buy("pack_rayo", "acct_1", requestId = "req_9"))
    assertEquals(listOf("pack_rayo" to "acct_1"), play.asked)
    assertEquals(listOf(Triple("pack_rayo", "tok_pack_rayo", "req_9")), sent)
    assertEquals(listOf("tok_pack_rayo"), play.finished)
    assertEquals(1, told)
  }

  @Test fun notRecordedIsKeptToSendAgain() = runTest {
    recording(fail = java.io.IOException("offline"))
    val o = purchases.buy("pack_rayo", "acct_1")
    assertTrue(o is PurchaseOutcome.NotRecorded)
    assertTrue(play.finished.isEmpty())
  }

  @Test fun aTestPurchaseIsFinishedWithNothingAdded() = runTest {
    recording(fail = KiffError.Server(403, "test_purchase"))
    assertEquals(PurchaseOutcome.NotAdded(Purchases.TEST_PURCHASE), purchases.buy("pack_rayo", "acct_1"))
    assertEquals(listOf("tok_pack_rayo"), play.finished)
  }

  @Test fun aTestPurchaseOfAPlanSaysThePlanWasntAddedNotCredits() = runTest {
    recording(fail = KiffError.Server(403, "test_purchase"))
    assertEquals(PurchaseOutcome.NotAdded(Purchases.TEST_PURCHASE_PLAN), purchases.buy("solo_month", "acct_1"))
    assertEquals(listOf("tok_solo_month"), play.finished)
  }

  @Test fun playUnconfirmedWithThePurchaseHeldSendsItToKiff() = runTest {
    // Play said OK without this product's purchase in its answer, but holds it unfinished: it goes to KIFF, as one Play says is
    // owned already does, and is finished once KIFF has it.
    recording()
    play.bought = { PlayStore.Bought(null, unconfirmed = true) }
    play.held += play.made("solo_month")
    assertEquals(PurchaseOutcome.Done, purchases.buy("solo_month", "acct_1"))
    assertEquals(listOf("solo_month"), sent.map { it.first })
    assertEquals(listOf("tok_solo_month"), play.finished)
  }

  @Test fun playUnconfirmedWithNothingHeldSaysSoWithRestore() = runTest {
    recording()
    play.bought = { PlayStore.Bought(null, unconfirmed = true) }
    // Another product held unfinished isn't this purchase.
    play.held += play.made("pack_rayo")
    val o = purchases.buy("solo_month", "acct_1")
    assertEquals(PurchaseOutcome.NotConfirmed, o)
    assertTrue("never read as a cancel: Restore is offered beside its line", o.offersRestore)
    assertTrue("nothing sent to KIFF", sent.isEmpty())
    assertTrue(play.finished.isEmpty())
  }

  @Test fun playUnconfirmedAndUnreadableIsStillSaid() = runTest {
    recording()
    play.bought = { PlayStore.Bought(null, unconfirmed = true) }
    play.unfinishedFails = true
    assertEquals(PurchaseOutcome.NotConfirmed, purchases.buy("solo_month", "acct_1"))
    assertTrue(sent.isEmpty())
  }

  @Test fun aCancelStaysQuiet() = runTest {
    recording()
    play.bought = { PlayStore.Bought(null) }
    play.held += play.made("solo_month")
    val o = purchases.buy("solo_month", "acct_1")
    assertEquals(PurchaseOutcome.Cancelled, o)
    assertFalse(o.offersRestore)
    assertTrue("a cancel sends nothing, even with one held", sent.isEmpty())
  }

  @Test fun anotherAccountsPurchaseIsNeverFinishedHere() = runTest {
    // Bought for another tafs account on this Google account: KIFF says so before it records anything. Consuming it here would
    // leave that account paid and uncredited if Play's notice were ever lost, so it stays unfinished, for Restore and KIFF.
    recording(fail = KiffError.Server(403, "not_this_account"))
    assertEquals(PurchaseOutcome.NotAdded(Purchases.ANOTHER_ACCOUNT), purchases.buy("pack_vonk", "acct_1"))
    assertTrue("never consumed on another account's phone", play.finished.isEmpty())
    // Acknowledged instead, so Play doesn't refund it after three days unacknowledged.
    assertEquals(listOf("tok_pack_vonk"), play.kept)
    // The same on Restore: sent, said, kept; an acknowledgement Play refuses doesn't change what's said, and the next Restore
    // tries again.
    val refused = StorePurchase("pack_vonk", "tok_2", finish = { play.finished += "tok_2" }, keep = { throw IllegalStateException("Play is unreachable") })
    assertEquals(PurchaseOutcome.NotAdded(Purchases.ANOTHER_ACCOUNT), purchases.deliver(refused, null))
    assertTrue(play.finished.isEmpty())
  }

  @Test fun onePaidForThatKiffCantAddIsKeptForSupport() = runTest {
    recording(fail = KiffError.Server(409, "billed_elsewhere"))
    assertEquals(PurchaseOutcome.NeedsSupport(Purchases.CONTACT_SUPPORT), purchases.buy("solo_monthly", "acct_1"))
    recording(fail = KiffError.Server(422, "unknown_product"))
    assertEquals(PurchaseOutcome.NeedsSupport(Purchases.CONTACT_SUPPORT), purchases.buy("pack_x", "acct_1"))
    assertTrue("never finished: the person paid", play.finished.isEmpty())
  }

  @Test fun cancelledPendingAndFailedSendNothing() = runTest {
    recording()
    play.bought = { PlayStore.Bought(null) }
    assertEquals(PurchaseOutcome.Cancelled, purchases.buy("pack_rayo", "acct_1"))
    play.bought = { PlayStore.Bought(null, pending = true) }
    assertEquals(PurchaseOutcome.Pending, purchases.buy("pack_rayo", "acct_1"))
    play.bought = { throw IllegalStateException("Google Play isn't available on this phone.") }
    assertEquals(PurchaseOutcome.Failed("Google Play isn't available on this phone."), purchases.buy("pack_rayo", "acct_1"))
    assertTrue(sent.isEmpty())
    assertNull(purchases.buying.value)
  }

  @Test fun restoreSendsEachAndSaysTheWorst() = runTest {
    play.held = mutableListOf(play.made("pack_a"), play.made("pack_b"))
    purchases.record = { product, _, _ -> if (product == "pack_b") throw KiffError.Server(409, "billed_elsewhere") }
    assertEquals(PurchaseOutcome.NeedsSupport(Purchases.CONTACT_SUPPORT), purchases.restore())
    assertEquals(listOf("tok_pack_a"), play.finished)
  }

  @Test fun notSignedInRecordsNothing() = runTest {
    assertTrue(purchases.buy("pack_rayo", "acct_1") is PurchaseOutcome.NotRecorded)
    assertTrue(play.finished.isEmpty())
  }

  @Test fun playsPeriodsReadAsWords() {
    assertEquals("month", PlayBillingStore.periodWords("P1M"))
    assertEquals("year", PlayBillingStore.periodWords("P1Y"))
    assertEquals("1 week", PlayBillingStore.lengthWords("P1W"))
    assertEquals("14 days", PlayBillingStore.lengthWords("P14D"))
    assertEquals(
      "Free for 1 week, then €4.99 a month. Renews every month until cancelled. Cancel any time in Google Play's subscriptions, at least a day before it renews.",
      UsageWords.soloTerms("€4.99", "month", "1 week"),
    )
  }

  // MARK: In the app

  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)

  private fun usage(google: Boolean, canAdd: Boolean = true) = """{"plan":"trial","period":{"start":"2026-10-01T00:00:00Z","end":"2026-11-01T00:00:00Z"},
    "can_add_tasks":$canAdd,"billing":{"source":""},
    "store":{"app_account_token":"acct_1","solo_product":"bot.tafs.solo"${if (google) ""","google_solo_product":"solo_monthly"""" else ""},
      "packs":[{"id":"rayo","name":"Rayo","line":"Rayo · 70 tasks","tasks":70,"months":12,"apple_product":"bot.tafs.rayo"${if (google) ""","google_product":"pack_rayo"""" else ""}}]}}"""

  private suspend fun model(playBilling: Boolean, google: Boolean = true, canAdd: Boolean = true, records: Int = 200): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme"}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
    transport.answer("GET /v1/me/usage", 200, usage(google, canAdd))
    // The balance says what the store may offer this person: Solo and packs, or nothing to someone who doesn't manage billing.
    transport.answer("GET /v1/usage/balance", 200, """{"balance":{"state":"ok","words":"No plan","buy":${if (canAdd) """{"solo":true,"packs":true}""" else "null"}},"plan_line":"No plan"}""")
    transport.answer("POST /v1/me/billing/google/purchases", records, if (records == 200) "{}" else """{"error":"could not record the purchase"}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    val m = AppModel(
      null, signer, KiffClient(transport), bot.tafs.app.kiff.TafsCloud(transport), secrets,
      clock = { Instant.parse("2026-10-28T09:00:00Z") }, sampleReplyDelayMs = 0, purchases = purchases, playBilling = playBilling,
    )
    m.restore()
    m.refreshUsage()
    return m
  }

  @Test fun nothingIsOfferedWithPlayBillingOff() = runTest {
    val m = model(playBilling = false)
    assertFalse(m.state.value.offersPurchases)
    m.buy("pack_rayo")
    assertTrue(play.asked.isEmpty())
  }

  @Test fun nothingIsOfferedUntilKiffNamesPlaysProducts() = runTest {
    assertFalse(model(playBilling = true, google = false).state.value.offersPurchases)
  }

  @Test fun nothingIsOfferedWhereTheBalanceOffersNothing() = runTest {
    assertFalse(model(playBilling = true, canAdd = false).state.value.offersPurchases)
  }

  @Test fun buyingCarriesTheAccountsTokenAndKiffRecordsItBeforePlayIsTold() = runTest {
    val m = model(playBilling = true)
    assertTrue(m.state.value.offersPurchases)
    assertEquals("€4.99", m.state.value.storeProducts["pack_rayo"]?.price)
    m.buy("pack_rayo")
    assertEquals(listOf("pack_rayo" to "acct_1"), play.asked)
    val body = String(transport.requestsTo("POST /v1/me/billing/google/purchases").single().body!!)
    assertEquals("""{"product":"pack_rayo","purchase_token":"tok_pack_rayo"}""", body)
    assertEquals(listOf("tok_pack_rayo"), play.finished)
    assertNull(m.state.value.tasksMessage)
  }

  /** The owner's gap 1: after Solo goes through, "Solo is on" only once KIFF reads it so (the balance offers packs, not Solo). */
  @Test fun soloIsOnOnlyOnceKiffReadsItSo() = runTest {
    val m = model(playBilling = true)
    transport.answer("GET /v1/usage/balance", 200, """{"balance":{"state":"ok","words":"Solo","buy":{"solo":false,"packs":true}},"plan_line":"Solo"}""")
    m.buy("solo_monthly")
    assertEquals(bot.tafs.app.app.PurchaseNote(bot.tafs.app.app.PurchaseNote.SOLO_ON, bot.tafs.app.model.Words.Billing.soloOn), m.state.value.purchaseNote)
  }

  @Test fun soloNotYetReadAsOnClaimsNothing() = runTest {
    val m = model(playBilling = true)
    // KIFF still offers Solo: it hasn't read the plan as Solo yet, so nothing says it's on.
    m.buy("solo_monthly")
    assertNull(m.state.value.purchaseNote)
  }

  @Test fun aPurchaseKiffHasntRecordedSaysSoUnderWhatWasTappedWithRestoreRightThere() = runTest {
    val m = model(playBilling = true, records = 500)
    val before = play.reads
    m.buy("pack_rayo")
    val note = m.state.value.purchaseNote!!
    assertEquals("pack_rayo", note.at)
    assertEquals("Bought. KIFF hasn't added it yet: tafs tries again when it opens.", note.words)
    assertTrue(note.offersRestore)
    // Not at the panel's end, and not finished with Play.
    assertNull(m.state.value.tasksMessage)
    assertTrue(play.finished.isEmpty())
    assertTrue("Play's offers are read again after a purchase", play.reads > before)
  }

  @Test fun playUnreachableBeforeBuyingSaysToTryAgainNotThatItIsntSold() = runTest {
    val m = model(playBilling = true)
    play.bought = { throw IllegalStateException(Purchases.PLAY_UNREACHABLE) }
    m.buy("pack_rayo")
    assertEquals("Couldn't reach Google Play. Try again.", m.state.value.purchaseNote?.words)
    assertEquals("pack_rayo", m.state.value.purchaseNote?.at)
    // Play's codes for not being reached, and not one for not selling.
    assertTrue(PlayBillingStore.unreachable(com.android.billingclient.api.BillingClient.BillingResponseCode.SERVICE_UNAVAILABLE))
    assertTrue(PlayBillingStore.unreachable(com.android.billingclient.api.BillingClient.BillingResponseCode.NETWORK_ERROR))
    assertFalse(PlayBillingStore.unreachable(com.android.billingclient.api.BillingClient.BillingResponseCode.ITEM_UNAVAILABLE))
  }

  /** Keeping another account's purchase acknowledges a pack, never a subscription: one KIFF can't grant must be left for Play to refund. */
  @Test fun keepingAcknowledgesAPackNeverASubscription() {
    assertTrue(PlayBillingStore.acknowledgesWhenKept(subscription = false, acknowledged = false))
    assertFalse("already acknowledged", PlayBillingStore.acknowledgesWhenKept(subscription = false, acknowledged = true))
    assertFalse("a subscription", PlayBillingStore.acknowledgesWhenKept(subscription = true, acknowledged = false))
    assertFalse(PlayBillingStore.acknowledgesWhenKept(subscription = true, acknowledged = true))
  }

  @Test fun aRestoreSaysHowItWentUnderRestore() = runTest {
    val m = model(playBilling = true)
    play.held = mutableListOf(play.made("pack_rayo", token = "tok_back"))
    m.restorePurchases()
    assertEquals(bot.tafs.app.app.PurchaseNote(bot.tafs.app.app.PurchaseNote.RESTORE, "Purchases restored."), m.state.value.purchaseNote)
    assertNull(m.state.value.buying)
  }

  @Test fun aRestoreThatFindsNothingNeverSaysRestored() = runTest {
    val m = model(playBilling = true)
    m.restorePurchases()
    assertEquals(bot.tafs.app.app.PurchaseNote(bot.tafs.app.app.PurchaseNote.RESTORE, "Nothing to restore."), m.state.value.purchaseNote)
    assertTrue(transport.requestsTo("POST /v1/me/billing/google/purchases").isEmpty())
  }

  @Test fun restoreIsOfferedOnlyWhileAPurchaseIsUnfinishedOrPlayCantSay() = runTest {
    val m = model(playBilling = true)
    // Nothing ever bought: nothing to send again.
    m.loadStore()
    assertFalse(m.state.value.restoreShown)
    // Play knows one KIFF hasn't recorded.
    play.held = mutableListOf(play.made("pack_rayo", token = "tok_left"))
    m.loadStore()
    assertTrue(m.state.value.restoreShown)
    // Play can't list them: offered, and a tap says what came of it.
    play.held = mutableListOf()
    play.unfinishedFails = true
    m.loadStore()
    assertTrue(m.state.value.restoreShown)
  }

  @Test fun aPurchaseKiffDidntRecordOffersRestore() = runTest {
    val m = model(playBilling = true, records = 500)
    m.buy("pack_rayo")
    assertTrue(m.state.value.purchaseNote!!.offersRestore)
    assertTrue(m.state.value.restoreShown)
  }

  @Test fun whatWasntFinishedIsSentAtSignIn() = runTest {
    play.held = mutableListOf(play.made("pack_rayo", token = "tok_left"))
    model(playBilling = true)
    assertEquals(1, transport.requestsTo("POST /v1/me/billing/google/purchases").size)
    assertEquals(listOf("tok_left"), play.finished)
  }

  @Test fun soloAndPacksAreOfferedAsTheBalanceSays() = runTest {
    val m = model(playBilling = true)
    val offer = m.state.value.balance!!.balance
    assertTrue(offer.offers("solo"))
    assertTrue(offer.offers("packs"))
    assertTrue(m.state.value.offersPurchases)
  }

  @Test fun wherePlayCantSellHereTheAppSaysSoInsteadOfAnEmptyPanel() = runTest {
    // Play billing off for this app on this phone (a build Play didn't install): Play answers, listing nothing.
    play.listed = { emptyList() }
    val m = model(playBilling = true)
    m.loadStore()
    val s = m.state.value
    assertTrue(s.storeLoaded)
    assertEquals(Purchases.PLAY_CANT_SELL, Purchases.buyNote(listOf("solo_monthly", "pack_rayo"), s.storeProducts.keys, s.storeLoaded, s.storeFailed))
  }
}
