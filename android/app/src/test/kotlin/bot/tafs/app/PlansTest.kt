package bot.tafs.app

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.Usage
import bot.tafs.app.model.Res
import bot.tafs.app.views.PlansPanel
import bot.tafs.app.views.USAGE_PLANS
import bot.tafs.app.views.USAGE_PLANS_ELSEWHERE
import bot.tafs.app.views.USAGE_PLANS_MANAGE
import bot.tafs.app.views.changesPlanHere
import bot.tafs.app.views.planChangeNote
import java.io.File
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Solo, Solo Plus and Solo Max in Plan & usage (docs/accounts.md, contracts/kiff-usage-plans.json): shown only once KIFF lists more
 * than Solo and marks exactly one, in KIFF's words, with nothing bought here; Manage (Play's page) and KIFF's change notes only for
 * whoever manages billing on a plan Google Play bills, and KIFF's line saying where for a plan another store bills.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h1600dp-port")
class PlansTest {
  @get:Rule val compose = createComposeRule()

  private val storeJson: String =
    KiffClient.json.parseToJsonElement(File("../../contracts/kiff-usage-plans.json").readText()).jsonObject["answer"].toString()

  private fun usage(source: String = "google", store: String = storeJson): Usage =
    KiffClient.json.decodeFromString(Usage.serializer(), """{"plan":"solo","billing":{"source":"$source"},"store":$store}""")

  @Test fun thePlansReadAsTheContractPinsThem() {
    val store = usage().store!!
    assertEquals("bot.tafs.solo.monthly", store.googleSoloProduct)
    assertEquals(listOf("solo", "plus", "max"), store.tiers.map { it.id })
    assertEquals(listOf("Solo", "Solo Plus", "Solo Max"), store.tiers.map { it.name })
    assertEquals(listOf("500 credits a month", "3,000 credits a month", "12,000 credits a month"), store.tiers.map { it.line })
    assertEquals(listOf(true, false, false), store.tiers.map { it.current })
    assertNull(store.tiers[0].changeNote)
    assertEquals("Your new monthly credits start now, in place of what's left of your current ones. Packs stay.", store.tiers[1].changeNote)
    assertEquals("Unused monthly credits end with the month. Packs never expire.", store.noRollover)
    assertTrue(store.billedElsewhere!!.contains("Google Play"))
  }

  /** With the tiers off, no plan marked, two marked or an id twice, no list is shown; a store from before plans still reads. */
  @Test fun theListShowsOnlyWithMoreThanSoloAndExactlyOneMarked() {
    assertTrue(usage(store = """{"google_solo_product":"s"}""").store!!.tiers.isEmpty())
    assertTrue("Solo alone", usage(store = """{"plans":[{"id":"solo","name":"Solo","line":"500","current":true}]}""").store!!.tiers.isEmpty())
    assertTrue("none marked", usage(store = """{"plans":[{"id":"solo","name":"Solo","line":"a"},{"id":"plus","name":"Solo Plus","line":"b"}]}""").store!!.tiers.isEmpty())
    assertTrue("two marked", usage(store = """{"plans":[{"id":"solo","name":"Solo","line":"a","current":true},{"id":"plus","name":"Solo Plus","line":"b","current":true}]}""").store!!.tiers.isEmpty())
    assertTrue("an id twice", usage(store = """{"plans":[{"id":"solo","name":"Solo","line":"a","current":true},{"id":"solo","name":"Solo Plus","line":"b"}]}""").store!!.tiers.isEmpty())
    val notAList = usage(store = """{"google_solo_product":"s","plans":"x","packs":[{"id":"p","name":"Pico","google_product":"g"}]}""").store!!
    assertTrue("plans of another shape", notAList.tiers.isEmpty())
    assertEquals("the store still reads", "s", notAList.googleSoloProduct)
    assertEquals(1, notAList.packs.size)
  }

  /** A row that doesn't read is left out, never the store; a direction character is taken out of KIFF's words; a blank line is none. */
  @Test fun aRowThatDoesntReadIsLeftOut() {
    val rlo = String(Character.toChars(0x202E))
    val store = usage(store = """{"plans":[{"id":"solo","name":"Solo","line":"500","current":true},{"id":"plus","line":"no name"},""" +
      """{"id":"max","name":"Solo$rlo Max","line":"12,000","current":"yes"}],"plans_words":{"no_rollover":" ","billed_elsewhere":7}}""").store!!
    assertEquals(listOf("solo", "max"), store.tiers.map { it.id })
    assertEquals("Solo Max", store.tiers[1].name)
    assertFalse("current only as KIFF's true", store.tiers[1].current)
    assertNull(store.noRollover)
    assertNull(store.billedElsewhere)
  }

  /** Only someone who manages billing, on a plan Google Play bills, changes the plan here; the note sits only beside another plan. */
  @Test fun manageAndTheChangeNotesAreOnlyForTheBillingManagerOnPlay() {
    assertTrue(changesPlanHere(usage("google"), managesBilling = true))
    assertFalse("a member", changesPlanHere(usage("google"), managesBilling = false))
    assertFalse("billed by the App Store", changesPlanHere(usage("apple"), managesBilling = true))
    assertFalse("billed on the web", changesPlanHere(usage("stripe"), managesBilling = true))
    val (solo, plus) = usage().store!!.tiers
    assertNull("never beside the current plan", planChangeNote(solo, changesHere = true))
    assertEquals("Your new monthly credits start now, in place of what's left of your current ones. Packs stay.", planChangeNote(plus, changesHere = true))
    assertNull("never where this phone can't change it", planChangeNote(plus, changesHere = false))
  }

  private fun draw(u: Usage, managesBilling: Boolean) {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent { TafsTheme { PlansPanel(u, managesBilling) } }
    compose.waitForIdle()
  }

  @Test fun onPlayTheManagerGetsManageAndTheNotes() {
    draw(usage("google"), managesBilling = true)
    compose.onNodeWithText("Solo Plus").assertExists()
    compose.onNodeWithText("Unused monthly credits end with the month. Packs never expire.").assertExists()
    compose.onNodeWithTag(USAGE_PLANS_MANAGE).assertExists()
    compose.onAllNodesWithText("Your new monthly credits start now, in place of what's left of your current ones. Packs stay.").assertCountEquals(2)
    compose.onAllNodesWithTag(USAGE_PLANS_ELSEWHERE).assertCountEquals(0)
  }

  @Test fun aPlanTheAppStoreBillsSaysWhereAndOffersNothing() {
    val apple = storeJson.replace("Your plan is billed by Google Play. Change it in the tafs app on Android.", "Your plan is billed by the App Store. Change it in the tafs app on your iPhone or iPad.")
    draw(usage("apple", apple), managesBilling = true)
    compose.onNodeWithTag(USAGE_PLANS_ELSEWHERE).assertExists()
    compose.onAllNodesWithTag(USAGE_PLANS_MANAGE).assertCountEquals(0)
    compose.onAllNodesWithText("Your new monthly credits start now, in place of what's left of your current ones. Packs stay.").assertCountEquals(0)
  }

  /** Someone who doesn't manage billing, on a plan Google Play bills: the list, with no control and never KIFF's "change it in the tafs app on Android". */
  @Test fun onPlaySomeoneWhoDoesntManageBillingGetsNoControlAndNoLine() {
    draw(usage("google"), managesBilling = false)
    compose.onNodeWithText("Solo Plus").assertExists()
    compose.onAllNodesWithTag(USAGE_PLANS_MANAGE).assertCountEquals(0)
    compose.onAllNodesWithTag(USAGE_PLANS_ELSEWHERE).assertCountEquals(0)
    compose.onAllNodesWithText("Your new monthly credits start now, in place of what's left of your current ones. Packs stay.").assertCountEquals(0)
  }

  @Test fun withTheTiersOffNothingIsDrawn() {
    draw(usage(store = """{"google_solo_product":"s","plans":[{"id":"solo","name":"Solo","line":"500","current":true}]}"""), managesBilling = true)
    compose.onAllNodesWithTag(USAGE_PLANS).assertCountEquals(0)
  }
}
