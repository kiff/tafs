package bot.tafs.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Access
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.KnobWire
import bot.tafs.app.kiff.SetupComponent
import bot.tafs.app.kiff.ShownComponent
import bot.tafs.app.model.Card
import bot.tafs.app.model.KnobWords
import bot.tafs.app.model.Words
import bot.tafs.app.model.Taf
import bot.tafs.app.views.CoachActions
import bot.tafs.app.views.CoachCard
import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

/**
 * Coach's app-event card (approvals in Coach): drawn from the live dial's stop the card names, in tafs cloud's words; its Approve
 * opens When's own sheet (the event's filters) and only that sheet's Approve is the dial's approval; a person who doesn't manage
 * the taf gets no button, and a card for a dial that isn't live any more approves nothing.
 */
class AppEventCardTest {
  @get:Rule(order = 0) val awake = AwakeDevice()

  @get:Rule(order = 1) val rule = createStableComposeRule()

  private val taf = Taf(id = "inbox-1", name = "Inbox summaries", job = "", tools = emptyList(), colorIndex = 1, card = Card(rules = emptyList(), issuedBy = "You"), now = "", cloudId = "taf_1")
  private val card = KiffClient.json.decodeFromString<SetupComponent>("""{"type":"app_event","id":"e1","taf_id":"taf_1","version":2,"trigger":"trg_event_1"}""")
  private val unversioned = KiffClient.json.decodeFromString<SetupComponent>("""{"type":"app_event","id":"e2","taf_id":"taf_1","trigger":"trg_event_1"}""")
  private val log = mutableListOf<String>()

  private fun knob(live: Int, state: String) = KiffClient.json.decodeFromString<KnobWire>(
    """{"version":$live,"does":{"label":"Summaries","line":""},"rim":{},"draft":null,
       "wakes":[{"id":"trg_event_1","kind":"app_event","grant":"g_1","label":"Outlook","words":"When a new email arrives in the inbox",
         "on":${state == "approved"},"state":"${if (state == "approved") "On" else "Needs your approval"}","tap":"Approve",
         ${if (state == "needed") "\"ok\":\"approve\"," else ""}
         "approval":{"state":"$state","grant":"g_1","event":"new_email","config":{"folder":"Inbox"}}}]}""",
  )

  private fun show(live: Int = 2, state: String = "needed", shown: SetupComponent = card, manage: Boolean = true) = rule.setShown {
    TafsTheme {
      CoachCard(
        ShownComponent(Instant.parse("2026-12-05T16:00:00Z"), "s1", "r1", shown),
        AppState(
          mode = Mode.kiff, ready = true, tafs = listOf(taf), knobs = mapOf("inbox-1" to knob(live, state)),
          access = mapOf("inbox-1" to Access(use = true, manage = manage)),
        ),
        CoachActions(
          answer = { type, id, a -> log += "$type $id $a" }, approve = { _, _, _ -> }, cancelSignIn = {},
          approveEvent = { t, trigger -> log += "approve $t $trigger"; true },
        ),
      )
    }
  }

  @Test fun theStopIsShownInTafsCloudsWordsAndApproveIsTheDialsOwn() {
    show()
    rule.onNodeWithText("Outlook", ignoreCase = true).assertIsDisplayed()
    // Whose event: the taf by its own name.
    rule.onNodeWithText("Inbox summaries").assertIsDisplayed()
    rule.onNodeWithText("When a new email arrives in the inbox").assertIsDisplayed()
    rule.onNodeWithText("Approve").performClick()
    rule.waitForIdle()
    // The card's Approve signs nothing: it opens When's sheet, with the filters exactly as they'll be subscribed.
    assertEquals(emptyList<String>(), log)
    // Each reached by scrolling the sheet, as a person on a short screen would, and seen before Approve is tapped.
    // The heading is an eyebrow, drawn in capitals.
    rule.onNodeWithText(KnobWords.EVENT_FILTERS, ignoreCase = true).performScrollTo().assertIsDisplayed()
    rule.onNodeWithText("folder · Inbox").performScrollTo().assertIsDisplayed()
    rule.onNodeWithText(KnobWords.approveWith(Words.Approval.Biometry.screenLock)).performScrollTo().assertIsDisplayed().performClick()
    rule.waitForIdle()
    assertEquals(listOf("approve inbox-1 trg_event_1", "app_event e1 approved"), log)
  }

  @Test fun closingTheSheetApprovesNothing() {
    show()
    rule.onNodeWithText("Approve").performClick()
    rule.waitForIdle()
    // Closed as a person would (Back): the sheet's own Cancel reads "Not now", as the card's does.
    androidx.test.espresso.Espresso.pressBack()
    rule.waitForIdle()
    assertEquals(emptyList<String>(), log)
    rule.onNodeWithText(KnobWords.EVENT_FILTERS, ignoreCase = true).assertDoesNotExist()
  }

  @Test fun aPersonWhoDoesntManageTheTafGetsNoButton() {
    show(manage = false)
    rule.onNodeWithText("When a new email arrives in the inbox").assertIsDisplayed()
    rule.onNodeWithText("Approve").assertDoesNotExist()
    rule.onNodeWithText(Words.Common.notNow).assertDoesNotExist()
  }

  @Test fun anApprovedStopSaysSoAndOffersNoButton() {
    show(state = "approved")
    rule.onNodeWithText("On").assertIsDisplayed()
    rule.onNodeWithText("Approve").assertDoesNotExist()
  }

  @Test fun aCardWithNoVersionApprovesNothing() {
    show(shown = unversioned)
    rule.onNodeWithText(KnobWords.REPLACED).assertIsDisplayed()
    rule.onNodeWithText("Approve").assertDoesNotExist()
  }

  @Test fun aCardForADialThatIsntLiveApprovesNothing() {
    show(live = 3)
    rule.onNodeWithText(KnobWords.REPLACED).assertIsDisplayed()
    rule.onNodeWithText("Approve").assertDoesNotExist()
  }
}
