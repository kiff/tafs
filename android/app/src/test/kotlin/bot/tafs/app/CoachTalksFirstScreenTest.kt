package bot.tafs.app

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Account
import bot.tafs.app.kiff.CoachConnect
import bot.tafs.app.kiff.CoachTools
import bot.tafs.app.model.ApprovalReadiness
import bot.tafs.app.model.ApprovalWords
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.COMPOSER_LOCKED
import bot.tafs.app.views.CoachActions
import bot.tafs.app.views.CoachScreen
import bot.tafs.app.views.ConnectionActions
import bot.tafs.app.views.DoorActions
import bot.tafs.app.views.LocalApprovalReadiness
import bot.tafs.app.views.TafActions
import kotlinx.serialization.json.JsonObject
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Coach talks first (design/coach-talks-first-mockup, frames 2 and 3): a phone with no fingerprint sees Coach's conversation and
 * its box, not the wall that asks for a fingerprint first; and once Coach is there with its tools still to give, the box stays
 * open on tafs cloud's `talks_first`, locked as before without it.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h900dp-port")
class CoachTalksFirstScreenTest {
  @get:Rule val compose = createComposeRule()

  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  private val actions = TafActions(
    answer = { _, _ -> }, togglePause = {}, revoke = {}, loadMemory = {}, forget = { _, _ -> }, loadChat = {},
    sendChat = { _, _, _, _ -> }, issuer = "KIFF",
    doors = DoorActions({}, { _, _ -> null }, { _, _, _ -> }, { _, _ -> }, { _, _, _, _ -> }, { _, _, _ -> }, { _, _, _, _ -> }, {}),
    coach = CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {}),
    connections = ConnectionActions({}, { false }),
  )

  private val account = AppState(
    mode = Mode.kiff, ready = true, coachChecked = true,
    kiffAccount = Account("t_01", "acme", capabilities = listOf("members.manage", "cards.manage")),
  )

  private fun show(state: AppState, talksFirst: Boolean, readiness: ApprovalReadiness = ApprovalReadiness.NoneEnrolled) = compose.setContent {
    TafsTheme {
      CompositionLocalProvider(LocalApprovalReadiness provides readiness) {
        CoachScreen(state, actions, loadCoach = {}, onBack = {}, talksFirst = talksFirst)
      }
    }
  }

  // The model offers talks-first only to a session holding this phone's approval key (AppModel.showTalksFirst): KIFF refuses the
  // draft from a view-only one, which is what a phone with no fingerprint signs in as (CoachStartTest, ApprovalKeyLaterTest).
  @Test fun aPhoneThatCanApproveSeesCoachsBoxWhenCoachTalksFirst() {
    show(account, talksFirst = true, readiness = ApprovalReadiness.Ready)
    // Coach's line and its box's hint say it.
    compose.onAllNodesWithText(Words.Coach.askAnything, useUnmergedTree = true).onFirst().assertExists()
    compose.onNodeWithText(ApprovalWords.FIRST_TAF, useUnmergedTree = true).assertDoesNotExist()
  }

  @Test fun withNoFingerprintTheWallStaysAsBefore() {
    show(account, talksFirst = false)
    compose.onNodeWithText(ApprovalWords.FIRST_TAF, useUnmergedTree = true).assertExists()
    compose.onNodeWithText(Words.Coach.askAnything, useUnmergedTree = true).assertDoesNotExist()
  }

  private val toGive = CoachTools(state = "to_give", connect = CoachConnect(JsonObject(emptyMap()), listOf("Read your tafs")))

  @Test fun coachThereWithToolsToGiveKeepsItsBoxOpenOnTalksFirst() {
    show(account.copy(coachCloudId = "setup_1", coachAgent = "setup-acme", coachTools = toGive.copy(talksFirst = true)), talksFirst = false)
    compose.onNodeWithTag(COMPOSER_LOCKED, useUnmergedTree = true).assertDoesNotExist()
    compose.onAllNodesWithText(Words.Coach.askAnything, useUnmergedTree = true).onFirst().assertExists()
  }

  @Test fun coachThereWithToolsToGiveLocksItsBoxWithoutTalksFirst() {
    show(account.copy(coachCloudId = "setup_1", coachAgent = "setup-acme", coachTools = toGive), talksFirst = false)
    compose.onNodeWithTag(COMPOSER_LOCKED, useUnmergedTree = true).assertExists()
  }
}
