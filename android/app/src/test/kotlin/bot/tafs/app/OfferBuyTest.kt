package bot.tafs.app

import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppModel
import bot.tafs.app.app.PurchaseConfirm
import bot.tafs.app.app.PurchaseNote
import bot.tafs.app.billing.PlanChange
import bot.tafs.app.billing.PlayStore
import bot.tafs.app.billing.Purchases
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import com.android.billingclient.api.BillingFlowParams.SubscriptionUpdateParams.ReplacementMode
import java.time.Instant
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Choose on a plan card (app 1.2): what [AppModel.buyOffered] buys from KIFF's offering. A plan that replaces one the account has
 * replaces Play's own subscription in KIFF's mode, and never starts a second one beside it, even when KIFF leaves the current
 * plan out of what's on sale (its sold switch off). Solo bought from its card says "Solo is on", as Solo's own button does.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class OfferBuyTest {
  private val play = FakePlayStore()
  private val purchases = Purchases(play)
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val signer = softwareSigner(FakeAuthenticator())

  private val solo = "bot.tafs.solo.monthly"
  private val plus = "bot.tafs.soloplus.monthly"
  private val max = "bot.tafs.solomax.monthly"

  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  private fun plan(id: String, product: String, current: Boolean = false, change: String? = null, mode: String? = null) =
    """{"id":"$id","kind":"plan","name":"$id","line":"$id line","credits":500,"product":"$product","current":$current,"buy":${!current}""" +
      (change?.let { ""","change":"$it"""" } ?: "") + (mode?.let { ""","google_replacement":"$it"""" } ?: "") + "}"

  private suspend fun model(offering: String, plan: String = "solo"): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme"}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
    transport.answer("GET /v1/me/usage", 200, """{"plan":"$plan","billing":{"source":"${if (plan == "trial") "" else "google"}"},
      "store":{"app_account_token":"acct_1","google_solo_product":"$solo","plans":[]}}""")
    transport.answer("GET /v1/usage/balance", 200, """{"balance":{"state":"ok","words":"Solo","buy":{"packs":true,"tiers":true}},"plan_line":"Solo"}""")
    transport.answer("GET /v1/offering", 200, offering)
    transport.answer("POST /v1/me/billing/google/purchases", 200, "{}")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    val m = AppModel(
      null, signer, KiffClient(transport), bot.tafs.app.kiff.TafsCloud(transport), secrets,
      clock = { Instant.parse("2026-12-03T09:00:00Z") }, sampleReplyDelayMs = 0, purchases = purchases, playBilling = true,
    )
    m.restore()
    m.refreshUsage()
    return m
  }

  private fun offering(billedBy: String?, vararg items: String) =
    """{"channel":"google","store":"google"${billedBy?.let { ""","billed_by":"$it"""" } ?: ""},"items":[${items.joinToString(",")}],"words":{}}"""

  @Test fun anUpgradeReplacesThisAccountsSubscriptionInKiffsMode() = runTest {
    val m = model(offering("google", plan("solo", solo, current = true), plan("solo_plus", plus, change = "upgrade", mode = "charge_full_price")))
    play.subscriptions += Triple(solo, "acct_1", "tok_solo")
    m.buyOffered("solo_plus")
    assertEquals(listOf(plus to "acct_1"), play.asked)
    assertEquals(listOf<PlanChange?>(PlanChange("tok_solo", ReplacementMode.CHARGE_FULL_PRICE)), play.changes)
  }

  /** KIFF left the current plan out (its sold switch off), yet the account's plan is billed by Play: nothing is bought. */
  @Test fun withNoCurrentPlanListedAPlayBilledAccountBuysNothing() = runTest {
    val m = model(offering("google", plan("solo_max", max, change = "upgrade", mode = "charge_full_price")), plan = "solo")
    play.subscriptions += Triple(plus, "acct_1", "tok_plus")
    m.buyOffered("solo_max")
    assertTrue("no second subscription beside Play's", play.asked.isEmpty())
    // And the card draws no Choose for it, so nothing is offered that couldn't be bought.
    val o = KiffClient.json.decodeFromString<bot.tafs.app.kiff.Offering>(offering("google", plan("solo_max", max, change = "upgrade", mode = "charge_full_price")))
    assertEquals(false, o.buyable(o.plans.single()))
  }

  /** An item that names a change replaces a plan even where KIFF says nothing of who bills it: without the current one, nothing. */
  @Test fun aChangeWithNoCurrentPlanBuysNothing() = runTest {
    val m = model(offering(null, plan("solo_plus", plus, change = "upgrade", mode = "charge_full_price")))
    m.buyOffered("solo_plus")
    assertTrue(play.asked.isEmpty())
  }

  /** Play doesn't list the current plan's subscription for this account: nothing is replaced, nothing bought. */
  @Test fun noPlayTokenForTheCurrentPlanBuysNothing() = runTest {
    val m = model(offering("google", plan("solo", solo, current = true), plan("solo_plus", plus, change = "upgrade", mode = "charge_full_price")))
    play.subscriptions += Triple(solo, "acct_2", "tok_someone_else")
    m.buyOffered("solo_plus")
    assertTrue(play.asked.isEmpty())
    assertEquals(Words.Billing.playCouldntRead, m.state.value.purchaseNote?.words)
  }

  /** A replacement mode this app doesn't know: no purchase, and the card draws no Choose for it. */
  @Test fun anUnknownReplacementModeBuysNothingAndDrawsNoChoose() = runTest {
    val m = model(offering("google", plan("solo", solo, current = true), plan("solo_plus", plus, change = "upgrade", mode = "with_time_proration")))
    play.subscriptions += Triple(solo, "acct_1", "tok_solo")
    val o = KiffClient.json.decodeFromString<bot.tafs.app.kiff.Offering>(offering("google", plan("solo", solo, current = true),
      plan("solo_plus", plus, change = "upgrade", mode = "with_time_proration")))
    assertEquals(false, o.buyable(o.plans.last()))
    m.buyOffered("solo_plus")
    assertTrue(play.asked.isEmpty())
  }

  /** Another store bills the plan (KIFF's billed_by), with or without its line and even with buy left on: no plan is bought, packs are. */
  @Test fun aPlanAnotherStoreBillsIsNeverBoughtHereButPacksAre() = runTest {
    val pack = """{"id":"credits-500","kind":"pack","name":"500 credits","line":"500","credits":500,"product":"bot.tafs.credits.500","buy":true}"""
    for (words in listOf("""{"billed_elsewhere":"Your plan is billed by Stripe."}""", "{}")) {
      val o = KiffClient.json.decodeFromString<bot.tafs.app.kiff.Offering>(
        """{"channel":"google","store":"google","billed_by":"stripe","items":[${plan("solo_plus", plus)},$pack],"words":$words}""")
      assertEquals(words, false, o.buyable(o.plans.single()))
      assertEquals(words, true, o.buyable(o.packs.single()))
    }
    val m = model(offering("stripe", plan("solo_plus", plus)))
    m.buyOffered("solo_plus")
    assertTrue(play.asked.isEmpty())
  }

  /** From no plan: a first purchase, with no change; Solo bought from its card says "Solo is on" once KIFF reads it so. */
  /**
   * Solo bought from no plan (design/purchase-confirm-mockup): Choose a plan gives way to the confirmation sheet, which waits until
   * KIFF reads Solo as the account's (frame 3), then confirms it (frame 2). Done closes it and leaves "Solo is on" on the buy panel,
   * only because KIFF read Solo. Plant: the note set at the buy, before KIFF has the plan, fails here.
   */
  @Test fun fromNoPlanSoloIsBoughtFreshAndConfirmedOnceKiffReadsIt() = runTest {
    val m = model(offering(null, plan("solo", solo), plan("solo_plus", plus)), plan = "trial")
    m.buyOffered("solo")
    assertEquals(listOf(solo to "acct_1"), play.asked)
    assertEquals(listOf<PlanChange?>(null), play.changes)
    assertEquals(PurchaseConfirm("solo", waiting = true), m.purchaseConfirm.value)
    assertNull("no note on the list while the sheet waits", m.state.value.purchaseNote)
    // KIFF now has Solo: the sheet's read turns it into frame 2.
    transport.answer("GET /v1/offering", 200, offering(null, plan("solo", solo, current = true), plan("solo_plus", plus)))
    val usages = transport.requestsTo("GET /v1/me/usage").size
    m.awaitPurchaseConfirmed()
    assertEquals(PurchaseConfirm("solo", waiting = false), m.purchaseConfirm.value)
    assertEquals("Plan & usage read in full once KIFF has the plan", usages + 1, transport.requestsTo("GET /v1/me/usage").size)
    assertEquals("Solo is on, set when KIFF read it, not on Done", PurchaseNote.SOLO_ON, m.state.value.purchaseNote?.at)
    m.dismissPurchaseConfirm()
    assertNull(m.purchaseConfirm.value)
    assertEquals(PurchaseNote.SOLO_ON, m.state.value.purchaseNote?.at)
  }

  /** KIFF already has the plan when Play's sheet closes: frame 2 at once, "Solo is on" with it, and no reads. */
  @Test fun aPlanKiffReadsAtOnceIsConfirmedWithNoWait() = runTest {
    val m = model(offering(null, plan("solo", solo), plan("solo_plus", plus)), plan = "trial")
    transport.answer("GET /v1/offering", 200, offering(null, plan("solo", solo, current = true), plan("solo_plus", plus)))
    m.buyOffered("solo")
    assertEquals(PurchaseConfirm("solo", waiting = false), m.purchaseConfirm.value)
    assertEquals(PurchaseNote.SOLO_ON, m.state.value.purchaseNote?.at)
    val offers = transport.requestsTo("GET /v1/offering").size
    m.awaitPurchaseConfirmed()
    assertEquals(offers, transport.requestsTo("GET /v1/offering").size)
  }

  /** A change Play makes at the renewal takes the sheet only with KIFF's own line for it; with none, today's lines, no sheet. */
  @Test fun aChangeAtTheRenewalNeedsKiffsLineForTheSheet() = runTest {
    play.bought = { PlayStore.Bought(null, scheduled = true) }
    val noted = """{"id":"solo","kind":"plan","name":"solo","line":"solo line","credits":500,"product":"$solo","buy":true,"change_note":"Solo starts at your next renewal."}"""
    val m = model(offering(null, noted, plan("solo_plus", plus)), plan = "trial")
    m.buyOffered("solo")
    assertEquals(PurchaseConfirm("solo", waiting = true, words = "Solo starts at your next renewal."), m.purchaseConfirm.value)
    m.dismissPurchaseConfirm()
    transport.reset()
    val bare = model(offering(null, plan("solo", solo), plan("solo_plus", plus)), plan = "trial")
    bare.buyOffered("solo")
    assertNull("no sheet spinning for a change that waits for the renewal", bare.purchaseConfirm.value)
  }

  /** Signed out while Play's sheet was open: Play's answer opens nothing on the screen that follows. */
  @Test fun aPurchaseThatEndsAfterASignOutOpensNoSheet() = runTest {
    lateinit var m: AppModel
    play.bought = { id -> kotlinx.coroutines.runBlocking { m.signOut(tellKiff = false) }; PlayStore.Bought(play.made(id)) }
    m = model(offering(null, plan("solo", solo), plan("solo_plus", plus)), plan = "trial")
    m.buyOffered("solo")
    assertNull(m.purchaseConfirm.value)
    assertNull(m.state.value.purchaseNote)
  }

  /**
   * The wait reads KIFF's offering alone, once per wait in [AppModel.CONFIRM_WAITS_MS] (6, backing off), then Plan & usage once in
   * full; a wait started again goes on from there and never starts the reads over. When the reads run out with no plan, the sheet
   * says KIFF hasn't added it yet ([PurchaseConfirm.notAdded]), never a wait with no end. Plants: a full read each tick, a count
   * kept per wait, or no line once the reads run out, fail here.
   */
  @Test fun aPlanKiffDoesntReadYetSaysNotAddedYetAndDoneSaysNothing() = runTest {
    val m = model(offering(null, plan("solo", solo), plan("solo_plus", plus)), plan = "trial")
    m.buyOffered("solo")
    val offers = transport.requestsTo("GET /v1/offering").size
    val usages = transport.requestsTo("GET /v1/me/usage").size
    m.awaitPurchaseConfirmed()
    assertEquals(PurchaseConfirm("solo", waiting = true, notAdded = true), m.purchaseConfirm.value)
    assertEquals("6 offering reads, then one in the full read", offers + AppModel.CONFIRM_WAITS_MS.size + 1, transport.requestsTo("GET /v1/offering").size)
    assertEquals("Plan & usage read in full once, at the end", usages + 1, transport.requestsTo("GET /v1/me/usage").size)
    // The sheet's wait started again (a rotation): it reads nothing more.
    m.awaitPurchaseConfirmed()
    assertEquals(offers + AppModel.CONFIRM_WAITS_MS.size + 1, transport.requestsTo("GET /v1/offering").size)
    m.dismissPurchaseConfirm()
    assertNull(m.purchaseConfirm.value)
    assertNull("Done says nothing until KIFF has the plan", m.state.value.purchaseNote)
  }

  /**
   * Try again on "not added yet": the reads start over, and frame 2 follows once KIFF marks the plan current. Try again does
   * nothing on a sheet still waiting, so a tap can't restart reads already running. Plant: Try again that keeps the count, or
   * clears [PurchaseConfirm.notAdded] without starting the reads over, fails here.
   */
  @Test fun tryAgainReadsKiffFromTheStartAndConfirmsOnceItHasThePlan() = runTest {
    val m = model(offering(null, plan("solo", solo), plan("solo_plus", plus)), plan = "trial")
    m.buyOffered("solo")
    m.checkPurchaseAgain()
    assertEquals("Try again does nothing while the sheet still waits", PurchaseConfirm("solo", waiting = true), m.purchaseConfirm.value)
    m.awaitPurchaseConfirmed()
    assertEquals(PurchaseConfirm("solo", waiting = true, notAdded = true), m.purchaseConfirm.value)
    m.checkPurchaseAgain()
    assertEquals(PurchaseConfirm("solo", waiting = true), m.purchaseConfirm.value)
    val offers = transport.requestsTo("GET /v1/offering").size
    // Still no plan: the reads run again, all six, and the line comes back.
    m.awaitPurchaseConfirmed()
    assertEquals(offers + AppModel.CONFIRM_WAITS_MS.size + 1, transport.requestsTo("GET /v1/offering").size)
    assertEquals(PurchaseConfirm("solo", waiting = true, notAdded = true), m.purchaseConfirm.value)
    // KIFF has added the plan by the next try: frame 2.
    m.checkPurchaseAgain()
    transport.answer("GET /v1/offering", 200, offering(null, plan("solo", solo, current = true), plan("solo_plus", plus)))
    m.awaitPurchaseConfirmed()
    assertEquals(false, m.purchaseConfirm.value?.waiting)
    assertEquals(PurchaseNote.SOLO_ON, m.state.value.purchaseNote?.at)
  }

  /**
   * Try again tapped while the sheet still reads (it isn't shown then, but a tap can't be ruled out): the reads go on where they
   * were, six in all, never three and six more. Plant: Try again without its "only once the reads ran out" guard fails here.
   */
  @Test fun tryAgainWhileStillReadingStartsNothingOver() = runTest {
    val m = model(offering(null, plan("solo", solo), plan("solo_plus", plus)), plan = "trial")
    m.buyOffered("solo")
    val offers = transport.requestsTo("GET /v1/offering").size
    val wait = launch { m.awaitPurchaseConfirmed() }
    testScheduler.advanceTimeBy(10_500)
    testScheduler.runCurrent()
    assertEquals("three reads by 10.5 s (2, 3 and 5 s apart)", offers + 3, transport.requestsTo("GET /v1/offering").size)
    m.checkPurchaseAgain()
    wait.join()
    assertEquals("six reads in all, then the full read", offers + AppModel.CONFIRM_WAITS_MS.size + 1, transport.requestsTo("GET /v1/offering").size)
    assertEquals(PurchaseConfirm("solo", waiting = true, notAdded = true), m.purchaseConfirm.value)
  }

  /**
   * The wait's last full read outlasts its account: signed in again and a plan bought there, the old wait, back from its read,
   * leaves that sheet alone (it never says "not added" for a purchase it never read). Plant: the end's account check removed
   * fails here.
   */
  @Test fun aWaitThatOutlastsItsAccountLeavesTheNextAccountsSheetAlone() = runTest {
    val m = model(offering(null, plan("solo", solo), plan("solo_plus", plus)), plan = "trial")
    m.buyOffered("solo")
    val offers = transport.requestsTo("GET /v1/offering").size
    val fullRead = transport.holdNext("GET /v1/me/usage")
    val wait = launch { m.awaitPurchaseConfirmed() }
    testScheduler.advanceTimeBy(53_000)
    testScheduler.runCurrent()
    assertEquals("the six reads are done, and the full read hangs", offers + AppModel.CONFIRM_WAITS_MS.size, transport.requestsTo("GET /v1/offering").size)
    m.useSession("at_2", "t_01")
    m.refreshUsage()
    m.buyOffered("solo")
    assertEquals(PurchaseConfirm("solo", waiting = true), m.purchaseConfirm.value)
    fullRead.complete(Unit)
    wait.join()
    assertEquals("the next account's sheet is its own", PurchaseConfirm("solo", waiting = true), m.purchaseConfirm.value)
  }

  /**
   * The wait's last full read outlasts its sheet: closed and another plan bought on the same account, the old wait, back from its
   * read, leaves the new sheet alone. Plant: the end's item check removed fails here.
   */
  @Test fun aWaitThatOutlastsItsSheetLeavesTheNextPurchasesSheetAlone() = runTest {
    val m = model(offering(null, plan("solo", solo), plan("solo_plus", plus)), plan = "trial")
    m.buyOffered("solo")
    val fullRead = transport.holdNext("GET /v1/me/usage")
    val wait = launch { m.awaitPurchaseConfirmed() }
    testScheduler.advanceTimeBy(53_000)
    testScheduler.runCurrent()
    m.dismissPurchaseConfirm()
    m.buyOffered("solo_plus")
    assertEquals(PurchaseConfirm("solo_plus", waiting = true), m.purchaseConfirm.value)
    fullRead.complete(Unit)
    wait.join()
    assertEquals("the next purchase's sheet is its own", PurchaseConfirm("solo_plus", waiting = true), m.purchaseConfirm.value)
  }

  /**
   * One of the loop's reads outlasts its account: signed in again and a plan bought there, the old wait stops as its read comes
   * back, and reads nothing more for a sheet it doesn't belong to. Plant: the after-read account check removed fails here.
   */
  @Test fun aLoopReadThatOutlastsItsAccountStopsTheOldWait() = runTest {
    val m = model(offering(null, plan("solo", solo), plan("solo_plus", plus)), plan = "trial")
    m.buyOffered("solo")
    val read = transport.holdNext("GET /v1/offering")
    val wait = launch { m.awaitPurchaseConfirmed() }
    testScheduler.advanceTimeBy(2_500)
    testScheduler.runCurrent()
    m.useSession("at_2", "t_01")
    m.refreshUsage()
    m.buyOffered("solo")
    read.complete(Unit)
    testScheduler.runCurrent()
    assertTrue("the old wait stops as its read comes back", wait.isCompleted)
  }

  /**
   * One of the loop's reads outlasts its sheet: closed and another plan bought on the same account, the old wait stops as its
   * read comes back. Plant: the after-read item check removed fails here.
   */
  @Test fun aLoopReadThatOutlastsItsSheetStopsTheOldWait() = runTest {
    val m = model(offering(null, plan("solo", solo), plan("solo_plus", plus)), plan = "trial")
    m.buyOffered("solo")
    val read = transport.holdNext("GET /v1/offering")
    val wait = launch { m.awaitPurchaseConfirmed() }
    testScheduler.advanceTimeBy(2_500)
    testScheduler.runCurrent()
    m.dismissPurchaseConfirm()
    m.buyOffered("solo_plus")
    read.complete(Unit)
    testScheduler.runCurrent()
    assertTrue("the old wait stops as its read comes back", wait.isCompleted)
  }

  @Test fun aPlanPlayStillHoldsSaysSoInItsOwnWordsAndIsntReadAgain() = runTest {
    val m = model(offering(null, plan("solo", solo), plan("solo_plus", plus)), plan = "trial")
    play.bought = { PlayStore.Bought(null, pending = true) }
    m.buyOffered("solo")
    assertEquals(PurchaseConfirm("solo", waiting = true, words = Words.Billing.pendingCredits), m.purchaseConfirm.value)
    val reads = transport.requestsTo("GET /v1/offering").size
    m.awaitPurchaseConfirmed()
    assertEquals(reads, transport.requestsTo("GET /v1/offering").size)
  }

  @Test fun aPackOrACancelledPlanKeepsTodaysLinesWithNoSheet() = runTest {
    val pack = """{"id":"pack_s","kind":"pack","name":"Pack S","credits":200,"product":"pack_s","buy":true}"""
    val m = model(offering(null, plan("solo", solo), pack), plan = "trial")
    m.buyOffered("pack_s")
    assertNull(m.purchaseConfirm.value)
    play.bought = { PlayStore.Bought(null) }
    m.buyOffered("solo")
    assertNull(m.purchaseConfirm.value)
  }
}
