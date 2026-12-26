package bot.tafs.app

import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.SetupChoice
import bot.tafs.app.kiff.SetupComponent
import bot.tafs.app.kiff.SetupQuestion
import bot.tafs.app.model.Res
import bot.tafs.app.views.QuestionsCard
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Coach's choices card as TalkBack reads it: each option says whether one or several may be picked (a radio button or a box), and
 * whether it's picked. A test by a person who can't see the card found nothing on the screen to tell (8 Dec); this keeps it checked.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class CoachChoiceSelectedTest {
  @get:Rule val compose = createComposeRule()

  @Test fun aPickedOptionReadsAsSelectedAndEachHasItsRole() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val card = SetupComponent(type = "questions", id = "q1", questions = listOf(
      SetupQuestion("what", "What should it do?", listOf(SetupChoice("remind", "Remind me to order"), SetupChoice("order", "Order for me"))),
      SetupQuestion("when", "When?", listOf(SetupChoice("w", "Every week"), SetupChoice("d", "Every day")), multi = true),
    ))
    compose.setContent { TafsTheme { QuestionsCard(card, null, null) { _, _, _ -> } } }
    fun role(r: Role) = SemanticsMatcher.expectValue(SemanticsProperties.Role, r)
    compose.onNodeWithText("Remind me to order").assert(role(Role.RadioButton)).assertIsNotSelected().performClick()
    compose.onNodeWithText("Remind me to order").assertIsSelected()
    compose.onNodeWithText("Order for me").assertIsNotSelected()
    compose.onNodeWithText("Every week").assert(role(Role.Checkbox)).performClick()
    compose.onNodeWithText("Every week").assertIsSelected()
  }

  @Test fun aQuestionWithNoChoiceStandsOpenToTypeIn() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val card = SetupComponent(type = "questions", id = "q2", questions = listOf(SetupQuestion("address", "Where should the pens be delivered?")))
    compose.setContent { TafsTheme { QuestionsCard(card, null, null) { _, _, _ -> } } }
    compose.onNodeWithText("Something else…").assertDoesNotExist()
    compose.onNode(hasSetTextAction()).assertExists().performTextInput("1 Rue de Test")
    compose.onNodeWithText("Send answers").assertIsEnabled()
  }
}
