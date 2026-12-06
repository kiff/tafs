package bot.tafs.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.billing.StoreProduct
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Balance
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.Usage
import bot.tafs.app.model.UsageWords
import bot.tafs.app.views.AccountActions
import bot.tafs.app.views.USAGE_PLAN_ROW
import bot.tafs.app.views.UsageSheet
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

/**
 * Plan & usage's Add credits, buying through Google Play (docs/android-app.md): where the balance offers them (`buy`) and KIFF's
 * usage names the Play products, each pack of credits shows at Play's price; with none named, nothing is offered. Solo, offered,
 * is the Choose a plan row to the plans screen, as on the iPhone, never a Start Solo button here. Run with `-e hold 8` for a
 * screenshot.
 */
class PlayOffersTest {
  @get:Rule(order = 0) val awake = AwakeDevice()

  @get:Rule(order = 1) val rule = createStableComposeRule()

  private val bought = mutableListOf<String>()

  private fun usage(google: Boolean) = KiffClient.json.decodeFromString<Usage>(
    """{"plan":"solo","period":{"start":"2026-11-01T00:00:00Z","end":"2026-12-01T00:00:00Z"},"billing":{"source":""},
    "store":{"app_account_token":"acct_1","solo_product":"bot.tafs.solo"${if (google) ""","google_solo_product":"solo_monthly"""" else ""},
      "packs":[{"id":"rayo","name":"Rayo","line":"Pack · 500 credits","credits":500,"apple_product":"bot.tafs.rayo"${if (google) ""","google_product":"pack_rayo"""" else ""}},
      {"id":"credits-firstmonth","name":"First month pack","line":"First month pack · 7,000 credits","credits":7000,"once":true${if (google) ""","google_product":"bot.tafs.credits.firstmonth"""" else ""}}]}}""",
  )

  private val coachIncluded = "Coach is included: enough to set up about 4 new jobs a month."

  private fun balance(solo: Boolean, packs: Boolean, firstMonth: String = "null", creditsPanel: Boolean = true) = KiffClient.json.decodeFromString<Balance>(
    """{"balance":{"state":"ok","words":"Solo · 260 of 500 credits left this period","buy":{"solo":$solo,"packs":$packs,"first_month":$firstMonth,"coach":"$coachIncluded"},"credits_panel":$creditsPanel},"plan_line":"Solo · 260 credits left"}""",
  )

  /** This period's credits, as tafs cloud words them for someone who ran nothing yet. */
  private val noCredits = bot.tafs.app.kiff.Credits(
    bot.tafs.app.kiff.CreditsPeriod(java.time.Instant.parse("2026-11-01T00:00:00Z"), java.time.Instant.parse("2026-12-01T00:00:00Z")),
    words = "This period: no credits used yet · ends on 30 Nov",
  )

  private val products = mapOf(
    "solo_monthly" to StoreProduct("solo_monthly", "Solo", "€4.99", period = "month", freeTrial = "1 week"),
    "pack_rayo" to StoreProduct("pack_rayo", "Rayo", "€9.99"),
    "bot.tafs.credits.firstmonth" to StoreProduct("bot.tafs.credits.firstmonth", "First month pack", "€99.99"),
  )

  private fun show(google: Boolean, solo: Boolean = true, packs: Boolean = true, firstMonth: String = "null", note: bot.tafs.app.app.PurchaseNote? = null, restore: Boolean = false, creditsPanel: Boolean = true) = rule.setShown {
    TafsTheme {
      UsageSheet(
        AppState(mode = Mode.kiff, ready = true, playBilling = true, usage = usage(google), balance = balance(solo, packs, firstMonth, creditsPanel), storeProducts = products, purchaseNote = note, restoreShown = restore, credits = noCredits),
        AccountActions(halt = {}, refreshHalt = {}, resumeHalt = { false }, refreshUsage = {}, buy = { bought += it }, restorePurchases = { bought += "restore" }),
        onClose = {},
      )
    }
  }

  @Test fun soloAndThePacksShowAtPlaysPricesOnceKiffNamesThem() {
    show(google = true)
    rule.onNodeWithTag(USAGE_PLAN_ROW).performScrollTo().assertIsDisplayed()
    assertEquals(0, rule.onAllNodesWithTextCount("Start Solo"))
    rule.onNodeWithText("Pack · 500 credits").performScrollTo().assertIsDisplayed()
    rule.onNodeWithText(UsageWords.PACKS_KEEP).assertIsDisplayed()
    rule.onNodeWithText("€9.99").assertIsDisplayed().performClick()
    rule.waitUntil(5_000) { bought.isNotEmpty() }
    assertEquals(listOf("pack_rayo"), bought)
    // Solo is chosen from the plans screen, so this panel adds credits. Nothing bought yet: no Restore.
    rule.onNodeWithText("ADD CREDITS").assertExists()
    assertEquals(0, rule.onAllNodesWithTextCount("Restore purchases"))
  }

  /** Solo offered: the Choose a plan row, with no Solo terms or Coach line here; the plans screen says them, in KIFF's cards. */
  @Test fun theSoloOfferIsTheChooseAPlanRow() {
    show(google = true, solo = true, packs = false)
    rule.onNodeWithTag(USAGE_PLAN_ROW).performScrollTo().assertIsDisplayed()
    assertEquals(0, rule.onAllNodesWithTextCount(UsageWords.soloTerms("€4.99", "month", "1 week")) + rule.onAllNodesWithTextCount("Start Solo"))
  }

  @Test fun withNoSoloOfferThereIsNoLineAboutCoach() {
    show(google = true, solo = false, packs = true)
    assertEquals(0, rule.onAllNodesWithTextCount(coachIncluded))
  }

  @Test fun onceSoloRunsThePanelAddsCredits() {
    show(google = true, solo = false, packs = true)
    rule.onNodeWithText("ADD CREDITS").assertExists()
    assertEquals(0, rule.onAllNodesWithTextCount("CHOOSE A PLAN"))
  }

  @Test fun theCreditsPanelShowsUnlessTafsCloudSaysNot() {
    show(google = true, creditsPanel = true)
    rule.onNodeWithText(noCredits.words).performScrollTo().assertIsDisplayed()
  }

  /** The period switch heads the Credits panel, above this period's words, so it never reads as one more Export row. */
  @Test fun theCreditsPeriodSwitchHeadsThePanel() {
    show(google = true, creditsPanel = true)
    val words = rule.onNodeWithText(noCredits.words).performScrollTo().assertIsDisplayed().fetchSemanticsNode().positionInRoot.y
    val period = rule.onNodeWithTag(bot.tafs.app.views.CREDITS_PERIOD).performScrollTo().assertIsDisplayed()
    period.assertTextEquals(UsageWords.LAST_PERIOD)
    assertEquals(true, period.fetchSemanticsNode().positionInRoot.y < words)
  }

  @Test fun aNewAccountWithNoPlanAndNoRunGetsNoCreditsPanel() {
    show(google = true, creditsPanel = false)
    rule.onNodeWithTag(USAGE_PLAN_ROW).performScrollTo().assertIsDisplayed()
    assertEquals(0, rule.onAllNodesWithTextCount(noCredits.words))
  }

  @Test fun restoreShowsWhileSomethingIsLeftToSendAgain() {
    show(google = true, restore = true)
    rule.onNodeWithText("Restore purchases").performScrollTo().assertIsDisplayed().performClick()
    rule.waitUntil(5_000) { bought.isNotEmpty() }
    assertEquals(listOf("restore"), bought)
  }

  @Test fun aPurchasesOutcomeShowsUnderWhatWasTappedWithRestoreThere() {
    val note = bot.tafs.app.app.PurchaseNote("pack_rayo", "Bought. KIFF hasn't added it yet: tafs tries again when it opens.", offersRestore = true)
    show(google = true, note = note, restore = true)
    // Right under the pack's row, above the panel's own Restore purchases.
    // Where each sits in the panel, scrolled out of view or not: the panel is taller than the screen now that it says what Solo gives
    // and what packs are for, and a clipped node's bounds read as empty.
    val line = rule.onNodeWithText(note.words).performScrollTo().assertIsDisplayed().fetchSemanticsNode().positionInRoot.y
    val pack = rule.onNodeWithText("Pack · 500 credits", useUnmergedTree = true).fetchSemanticsNode().positionInRoot.y
    val restores = rule.onAllNodes(androidx.compose.ui.test.hasText("Restore purchases")).fetchSemanticsNodes().map { it.positionInRoot.y }.sorted()
    assertEquals(2, restores.size)
    assertEquals(true, line > pack && line < restores.last())
    // The Restore offered with it is the one just under it, brought into view first: the panel is taller than the screen.
    rule.onAllNodes(androidx.compose.ui.test.hasText("Restore purchases"))[0].performScrollTo().performClick()
    rule.waitUntil(5_000) { bought.isNotEmpty() }
    assertEquals(listOf("restore"), bought)
  }

  @Test fun onlyWhatTheBalanceOffersIsShown() {
    show(google = true, solo = true, packs = false)
    rule.onNodeWithTag(USAGE_PLAN_ROW).performScrollTo().assertIsDisplayed()
    assertEquals("no pack offered", 0, rule.onAllNodesWithTextCount("Pack · 500 credits"))
  }

  @Test fun aFirstMonthPackThatCantBeBoughtYetIsNeverShownGreyed() {
    show(google = true, solo = true, packs = false, firstMonth = """{"ready":false,"words":"Add it once Solo starts."}""")
    rule.onNodeWithTag(USAGE_PLAN_ROW).performScrollTo().assertIsDisplayed()
    assertEquals(0, rule.onAllNodesWithTextCount("First month pack · 7,000 credits"))
    assertEquals(0, rule.onAllNodesWithTextCount("Add it once Solo starts."))
  }

  @Test fun onceSoloRunsTheFirstMonthPackIsBoughtAtPlaysPrice() {
    show(google = true, solo = false, packs = true, firstMonth = """{"ready":true,"words":null}""")
    val first = rule.onNodeWithText("First month pack · 7,000 credits").performScrollTo().assertIsDisplayed().fetchSemanticsNode().positionInRoot.y
    // First among the packs (where each sits, in view or not).
    assertEquals(true, first < rule.onNodeWithText("Pack · 500 credits", useUnmergedTree = true).fetchSemanticsNode().positionInRoot.y)
    rule.onNodeWithText("€99.99").assertIsDisplayed().performClick()
    rule.waitUntil(5_000) { bought.isNotEmpty() }
    assertEquals(listOf("bot.tafs.credits.firstmonth"), bought)
    assertEquals("shown once", 1, rule.onAllNodesWithTextCount("First month pack · 7,000 credits"))
  }

  @Test fun theFirstMonthPackIsHiddenWhenTafsCloudDoesntOfferIt() {
    show(google = true, solo = false, packs = true)
    rule.onNodeWithText("Pack · 500 credits").performScrollTo().assertIsDisplayed()
    assertEquals(0, rule.onAllNodesWithTextCount("First month pack · 7,000 credits"))
  }

  @Test fun nothingIsOfferedUntilKiffNamesPlaysProducts() {
    show(google = false)
    rule.waitForIdle()
    assertEquals(0, rule.onAllNodesWithTextCount("Start Solo") + rule.onAllNodesWithTextCount("Restore purchases"))
  }

  @Test fun nothingIsOfferedWhereTheBalanceOffersNothing() {
    show(google = true, solo = false, packs = false)
    rule.waitForIdle()
    assertEquals(0, rule.onAllNodesWithTextCount("Start Solo") + rule.onAllNodesWithTextCount("Restore purchases"))
  }

  private fun androidx.compose.ui.test.junit4.ComposeContentTestRule.onAllNodesWithTextCount(text: String) =
    onAllNodes(androidx.compose.ui.test.hasText(text)).fetchSemanticsNodes().size
}
