package bot.tafs.app

import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.assertTextEquals
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.AgentDraft
import bot.tafs.app.kiff.DraftLine
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.Res
import bot.tafs.app.views.DraftCardsView
import bot.tafs.app.views.DraftLinesFolded
import androidx.compose.ui.text.TextStyle
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** A draft's served lines as drawn: open, in their groups with a heading each; folded or signed, the same headings over the words. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h900dp-port")
class CardLinesDrawnTest {
  @get:Rule val compose = createComposeRule()

  private val draft = KiffClient.json.decodeFromString<AgentDraft>(
    """{"id":"d","status":"draft","version":"v1","cards":[{"lines":["Refund a payment: up to €204 each"]}],"category_lines":[
      {"group":"cant","category":"closed","words":"Can't delete anything"},
      {"group":"goes_ahead","category":"money","words":"Refunds a payment, up to €204 each"},
      {"group":"asks_first","category":"send","words":"Answers the person who wrote"}]}""",
  )

  @Test fun openTheLinesAreDrawnUnderTheirGroupsAndAnEmptyGroupIsLeftOut() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent { TafsTheme { DraftCardsView(draft) } }
    for (g in listOf("goes_ahead", "asks_first", "cant")) compose.onAllNodesWithTag("draft-lines-group-$g", useUnmergedTree = true).assertCountEquals(1)
    compose.onAllNodesWithTag("draft-lines-group-hands_to_you", useUnmergedTree = true).assertCountEquals(0)
    // The Cards' own lines aren't drawn in their place.
    compose.onAllNodesWithText("Refund a payment: up to €204 each").assertCountEquals(0)
  }

  @Test fun foldedOrSignedTheCantLineStaysUnderItsHeading() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent { TafsTheme { Column { DraftLinesFolded(draft, TextStyle.Default) } } }
    compose.onNodeWithTag("draft-folded-group-cant", useUnmergedTree = true).assertTextEquals(DraftLine.heading("cant")!!)
    compose.onAllNodesWithTag("draft-folded-group-goes_ahead", useUnmergedTree = true).assertCountEquals(1)
    compose.onAllNodesWithText("Can't delete anything").assertCountEquals(1)
  }
}
