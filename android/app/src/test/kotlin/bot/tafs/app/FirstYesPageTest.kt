package bot.tafs.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.model.FlowWords
import bot.tafs.app.model.Res
import bot.tafs.app.model.WelcomeFlow
import bot.tafs.app.model.Words
import bot.tafs.app.views.FIRST_YES_GO
import bot.tafs.app.views.FIRST_YES_LEAVE
import bot.tafs.app.views.FirstYesContent
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/**
 * The page about the yes, as the shared flow has it (contracts/flows/welcome.json, `first_yes`): its words for a phone, Continue
 * on to the fingerprint and Not now back; opened by "Why?", Back alone.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class FirstYesPageTest {
  @get:Rule val compose = createComposeRule()

  private val flow = WelcomeFlow.parse(File("../../contracts/flows/welcome.json").readText())!!
  private val page get() = flow.firstYes!!

  @Before fun words() {
    RuntimeEnvironment.setQualifiers("en-w411dp-h2400dp-xhdpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
  }

  /** Every word the page names, for each kind of device, is one this app can say: a page with one it lacks isn't drawn. */
  @Test fun everyWordOfThePageIsOneTheAppCanSay() {
    assertNotNull("the flow has the page", flow.firstYes)
    val missing = FlowWords.keysOf(page).filterNot { it in FlowWords.keys }
    assertTrue("keys the app can't say: $missing", missing.isEmpty())
    assertTrue(FlowWords.canSay(page))
  }

  @Test fun itSaysThePhonesWordsAndContinueGoesOn() {
    val answers = mutableListOf<Boolean>()
    compose.setContent { TafsTheme { FirstYesContent(page, why = false) { answers += it } } }
    compose.onNodeWithText(Words.Welcome.yesTitle).assertIsDisplayed()
    compose.onNodeWithText(Words.Welcome.staysPhone).assertExists()
    compose.onNodeWithText(Words.Common.notNow).assertExists()
    compose.onNodeWithTag(FIRST_YES_GO).performClick()
    compose.onNodeWithTag(FIRST_YES_LEAVE).performClick()
    assertEquals(listOf(true, false), answers)
  }

  @Test fun openedByWhyItHasBackAlone() {
    val answers = mutableListOf<Boolean>()
    compose.setContent { TafsTheme { FirstYesContent(page, why = true) { answers += it } } }
    compose.onNodeWithTag(FIRST_YES_GO).assertDoesNotExist()
    compose.onNodeWithText(Words.Common.back).assertExists()
    compose.onNodeWithTag(FIRST_YES_LEAVE).performClick()
    assertEquals(listOf(false), answers)
  }
}
