package bot.tafs.app

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.model.Res
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.model.FlowWords
import bot.tafs.app.model.WelcomeFlow
import bot.tafs.app.model.Words
import bot.tafs.app.views.WELCOME_GO
import bot.tafs.app.views.WELCOME_LEAVE
import bot.tafs.app.views.WelcomePages
import bot.tafs.app.views.WelcomeStep
import bot.tafs.app.views.welcomeStep
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The first pages after a sign-in, drawn from the shared flow (contracts/flows/welcome.json): its pages, its order and its words
 * by key, none of them written by the app.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h1200dp-port")
class WelcomePagesTest {
  @get:Rule val compose = createComposeRule()

  private val flow: WelcomeFlow = WelcomeFlow.parse(File("../../contracts/flows/welcome.json").readText())!!

  /** Every word a page after a sign-in names is one this app can say: a key the table lacks fails here, not on a person's phone. */
  @Test fun everyKeyOfTheFirstPagesIsOneTheAppCanSay() {
    val pages = flow.signedIn
    assertTrue("the flow has pages after a sign-in", pages.isNotEmpty())
    val missing = pages.flatMap(FlowWords::keysOf).filterNot { it in FlowWords.keys }
    assertEquals("keys the app can't say", emptyList<String>(), missing)
    // And the table says no key that isn't in app/strings.
    val strings = File("../../app/strings/en").listFiles()!!.filter { it.extension == "json" }.joinToString("\n") { it.readText() }
    FlowWords.keys.forEach { assertTrue("$it is in app/strings", "\"$it\"" in strings) }
  }

  @Test fun eachButtonGoesWhereTheFlowSays() {
    val pages = flow.signedIn
    pages.forEach { page ->
      listOfNotNull(page.go, page.leave, page.other).forEach { button ->
        val step = welcomeStep(pages, button)
        val i = pages.indexOfFirst { it.id == button.to }
        when {
          i >= 0 -> assertEquals(WelcomeStep.Page(i), step)
          button.to == "coach" -> assertEquals(WelcomeStep.Coach, step)
          else -> assertEquals(WelcomeStep.Out, step)
        }
      }
    }
    assertEquals(WelcomeStep.Out, welcomeStep(pages, null))
  }

  @Test fun aFlowThatCantBeReadIsNoFlow() {
    assertNull(WelcomeFlow.parse("not json"))
    assertNull(WelcomeFlow.parse("{}"))
    assertNotNull(WelcomeFlow.parse("""{"pages":{"order":[]}}"""))
  }

  @Test fun aPageNamingAKeyTheAppLacksIsntDrawn() {
    val page = flow.signedIn.first()
    assertTrue(FlowWords.canSay(page))
    assertFalse(FlowWords.canSay(page.copy(title = "welcome.a_key_nobody_wrote")))
  }

  private fun draw(flow: WelcomeFlow, done: MutableList<Boolean>) {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent { TafsTheme { WelcomePages(flow) { done += it } } }
  }

  /** The pages in the flow's order: each one's Next shows the next, and the last one's button opens Coach. */
  @Test fun thePagesComeInTheFlowsOrderAndTheLastOpensCoach() {
    val done = mutableListOf<Boolean>()
    draw(flow, done)
    val pages = flow.signedIn
    pages.forEachIndexed { i, page ->
      compose.onNodeWithText(FlowWords.say(page.title!!)!!).assertExists()
      compose.onNodeWithTag(WELCOME_GO).performClick()
      compose.waitForIdle()
      if (i < pages.lastIndex) assertEquals("not left before the last page", emptyList<Boolean>(), done)
    }
    assertEquals(listOf(pages.last().go?.to == "coach"), done)
  }

  @Test fun skipLeavesWhereTheFlowSays() {
    val done = mutableListOf<Boolean>()
    draw(flow, done)
    compose.onNodeWithTag(WELCOME_LEAVE).performClick()
    compose.waitForIdle()
    assertEquals(listOf(flow.signedIn.first().leave?.to == "coach"), done)
  }

  /** With no page it can say, the app shows the one page it had before, and its Let's go leaves them. */
  @Test fun withNoPageItCanSayTheOldPageStandsIn() {
    val done = mutableListOf<Boolean>()
    draw(flow.copy(pages = WelcomeFlow.Pages(flow.pages.order.map { it.copy(title = "welcome.a_key_nobody_wrote") })), done)
    compose.onNodeWithText(Words.SignIn.connected).assertExists()
    compose.onNodeWithText(Words.SignIn.letsGo).performClick()
    compose.waitForIdle()
    assertEquals(listOf(false), done)
  }
}
