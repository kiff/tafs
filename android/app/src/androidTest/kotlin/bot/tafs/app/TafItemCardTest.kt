package bot.tafs.app

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import bot.tafs.app.app.AppModel
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.TafItem
import bot.tafs.app.kiff.TafItemCard
import bot.tafs.app.views.ITEMS_MORE
import bot.tafs.app.views.ITEM_CARD
import bot.tafs.app.views.ITEM_LINK
import bot.tafs.app.views.ITEM_QUOTE
import bot.tafs.app.views.LocalTafItems
import bot.tafs.app.views.TafItemCardView
import bot.tafs.app.views.TafItemsPanel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

/**
 * A taf's items on its Activity (docs/android-app.md, "A taf's items"): one generic card each, drawn from what tafs cloud served,
 * every `display` as served, someone else's words set apart, a link tappable only when it passed the check, and More only while
 * tafs cloud names a next page. Fails when a refused link is drawn as a link (plant: the check skipped), or when More shows with no
 * next.
 */
class TafItemCardTest {
  @get:Rule(order = 0) val awake = AwakeDevice()

  @get:Rule(order = 1) val rule = createStableComposeRule()

  private fun item(json: String) = TafItem.read(KiffClient.json.parseToJsonElement(json))!!

  private val trip = item(
    """{"schema":1,"id":"trip:LIS","kind":"trip","kind_label":{"text":"Trip","by":"taf"},"icon":"plane","taf":"taf-1",
       "title":{"text":"Lisbon, 12–15 December","by":"taf"},"state":{"code":"done","label":"Done","tone":"done","note":{"text":"Booked","by":"taf"}},
       "source":{"line":"by Front desk"},
       "headline":{"label":{"text":"Total","by":"taf"},"value":{"type":"money","amount_minor":61240,"currency":"EUR"},"display":"€612.40"},
       "facts":[{"label":{"text":"Travellers","by":"taf"},"value":{"type":"count","n":2},"display":"2"},
                {"label":{"text":"Asked for","by":"taf"},"value":{"type":"text","text":"Window seat"},"display":"Window seat","by":"them"}],
       "steps":[{"text":"Flight held","by":"taf","state":{"code":"done","label":"Done","tone":"done"},"at_display":"6 Dec 2026, 09:55"}],
       "steps_line":"1 of 1 done",
       "links":[{"text":"Booking","host":"booking.example.com","url":"https://booking.example.com/x"}]}""",
  )

  private fun card(item: TafItem) = rule.setShown { TafsTheme { TafItemCardView(TafItemCard.of(item)) } }

  // The card is one tappable node, so its parts are counted in the unmerged tree.
  private fun tagCount(tag: String) = rule.onAllNodes(hasTestTag(tag), useUnmergedTree = true).fetchSemanticsNodes().size

  @Test fun anItemDrawsEveryPartItServesWithEachDisplayAsServed() {
    card(trip)
    rule.onNodeWithText("Trip").assertIsDisplayed()
    rule.onNodeWithText("Done", substring = false).assertExists()
    rule.onNodeWithText("Lisbon, 12–15 December").assertIsDisplayed()
    rule.onNodeWithText("Booked").assertIsDisplayed()
    rule.onNodeWithText("€612.40").assertIsDisplayed()
    // The card shows the steps as a bar with tafs cloud's line; each step, with its time, is on the opened item.
    rule.onNodeWithText("1 of 1 done").assertIsDisplayed()
    rule.onNodeWithText("by Front desk").assertIsDisplayed()
    rule.onNodeWithTag(ITEM_CARD).performClick()
    rule.waitForIdle()
    rule.onNodeWithText("Flight held", useUnmergedTree = true).assertIsDisplayed()
    rule.onNodeWithText("6 Dec 2026, 09:55", useUnmergedTree = true).assertIsDisplayed()
  }

  @Test fun someoneElsesWordsAreSetApart() {
    card(trip)
    // The one value the taf quoted, and only it.
    assertEquals(1, tagCount(ITEM_QUOTE))
    rule.onNode(hasTestTag(ITEM_QUOTE), useUnmergedTree = true).assertExists()
    rule.onNodeWithText("Window seat", useUnmergedTree = true).assertIsDisplayed()
  }

  @Test fun aCheckedLinkIsALink() {
    card(trip)
    rule.onNodeWithTag(ITEM_LINK).assertIsDisplayed()
  }

  /** One the check refuses (here, user info before the host) is its words alone: drawn, never a link. */
  @Test fun aRefusedLinkIsItsWordsAlone() {
    card(trip.copy(links = listOf(TafItem.Link("Booking", "booking.example.com", "https://user@booking.example.com/x"))))
    rule.onNodeWithText("Booking").assertIsDisplayed()
    assertEquals(0, tagCount(ITEM_LINK))
  }

  @Test fun moreShowsOnlyWhileTafsCloudNamesANextPage() {
    val asked = mutableListOf<Boolean>()
    rule.setShown {
      CompositionLocalProvider(LocalTafItems provides mapOf("t1" to AppModel.TafItems(listOf(trip), next = "c"))) {
        TafsTheme { TafItemsPanel("t1") { _, more -> asked += more } }
      }
    }
    rule.onNodeWithText("Lisbon, 12–15 December").assertIsDisplayed()
    rule.onNodeWithTag(ITEMS_MORE).performClick()
    rule.waitForIdle()
    // The panel reads only More: the first page is the Activity's to read, once as it opens.
    assertEquals(listOf(true), asked)
  }

  @Test fun noNextNoMoreAndNoItemsNothingDrawn() {
    rule.setShown {
      CompositionLocalProvider(LocalTafItems provides mapOf("t1" to AppModel.TafItems(listOf(trip)), "t2" to AppModel.TafItems())) {
        TafsTheme {
          androidx.compose.foundation.layout.Column {
            TafItemsPanel("t1") { _, _ -> }
            TafItemsPanel("t2") { _, _ -> }
          }
        }
      }
    }
    assertEquals(0, tagCount(ITEMS_MORE))
    // t2 keeps none: only t1's one card is drawn.
    assertEquals(1, rule.onAllNodes(hasText("by Front desk")).fetchSemanticsNodes().size)
    assertTrue(rule.onAllNodes(hasText("Lisbon, 12–15 December")).fetchSemanticsNodes().size == 1)
  }
}
