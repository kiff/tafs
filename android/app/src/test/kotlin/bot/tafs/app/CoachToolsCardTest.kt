package bot.tafs.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.CoachConnect
import bot.tafs.app.kiff.CoachTools
import bot.tafs.app.kiff.CoachToolsStep
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.COACH_TOOLS_CARD
import bot.tafs.app.views.COACH_TOOLS_DETAILS
import bot.tafs.app.views.CoachChatActions
import bot.tafs.app.views.CoachToolsCard
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Coach's tools as a Needs you card (docs/coach.md, "Coach's tools as a needs-you card"): tafs cloud's title, intro, give and
 * details under the app's own Needs you, the button giving where the step itself would, Each tool and its limits opening the
 * step, and nothing once the tools are given.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class CoachToolsCardTest {
  @get:Rule val compose = createComposeRule()

  @Before fun phone() {
    RuntimeEnvironment.setQualifiers("en-w393dp-h852dp-xxhdpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
  }

  private val step = CoachToolsStep(
    title = "Coach's tools, still to give", intro = "Coach needs these to look after your tafs.",
    give = "Give them now", details = "Each tool and its limits",
  )
  private var gave = 0
  private var opened = 0

  private fun card(tools: CoachTools?) {
    compose.setContent {
      TafsTheme {
        CoachToolsCard(AppState(mode = Mode.kiff, ready = true, coachTools = tools), CoachChatActions(giveTools = { gave++; true })) { opened++ }
      }
    }
  }

  @Test fun toolsStillToGiveShowAsANeedsYouCardInTafsCloudsWords() {
    card(CoachTools(state = "to_give", connect = CoachConnect(JsonObject(emptyMap())), step = step))
    compose.onNodeWithTag(COACH_TOOLS_CARD).assertIsDisplayed()
    compose.onNodeWithText(Words.Chat.needsYou, ignoreCase = true).assertIsDisplayed()
    compose.onNodeWithText(step.title).assertIsDisplayed()
    compose.onNodeWithText(step.intro).assertIsDisplayed()
    compose.onNodeWithText(step.details).assertIsDisplayed()
    compose.onNodeWithText(step.give).performClick()
    compose.waitForIdle()
    assertEquals("the button gives the tools in place", 1, gave)
    assertEquals("and opens nothing", 0, opened)
    compose.onNodeWithTag(COACH_TOOLS_DETAILS).performClick()
    assertEquals("Each tool and its limits opens the step", 1, opened)
  }

  @Test fun withNothingToSignHereTheButtonOpensTheStepAndGivesNothing() {
    // Only newer tools' Cards missing: no connections' batch to sign from the card, so the step itself opens.
    card(CoachTools(state = "missing_cards", step = step))
    compose.onNodeWithText(step.give).performClick()
    compose.waitForIdle()
    assertEquals(0, gave)
    assertEquals(1, opened)
  }

  @Test fun givenToolsDrawNoCard() {
    card(CoachTools(state = "given", step = step))
    compose.onNodeWithTag(COACH_TOOLS_CARD).assertDoesNotExist()
  }

  @Test fun aTafsCloudFromBeforeTheStepsWordsShowsTheAppsOwn() {
    card(CoachTools(state = "to_give", connect = CoachConnect(JsonObject(emptyMap()))))
    compose.onNodeWithText(Words.Coach.Tools.give).assertIsDisplayed()
  }
}
