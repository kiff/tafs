package bot.tafs.app

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.style.ResolvedTextDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.model.Res
import bot.tafs.app.views.HomeView
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Home's two lines on a right-to-left screen, as Compose lays them out (docs/android-app.md, "Right to left"): tafs cloud's
 * lines are in the app's language, but one may start with a figure or "taf" ("1 taf يعمل."), and a paragraph takes its
 * direction from its first strong letter, so without the app's Text (design/DirectedText.kt) the line ran left to right (175, the owner's OPPO,
 * fixed in 176). Each test reads the paragraph direction from the line's own text layout, so it fails on that code.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class RtlHomeLinesTest {
  @get:Rule val compose = createComposeRule()

  private fun home(direction: LayoutDirection, headline: String, needsYou: String) {
    RuntimeEnvironment.setQualifiers("w400dp-h3000dp")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent {
      CompositionLocalProvider(androidx.compose.ui.platform.LocalLayoutDirection provides direction) {
        TafsTheme {
          HomeView(
            AppState(mode = Mode.kiff, ready = true, listLoaded = true, headline = headline,
              needsYou = bot.tafs.app.kiff.NeedsYouCount(0, needsYou)),
            onNeedsYou = {}, onPlayNext = {}, onOpenTaf = {}, onHaltAll = {},
          )
        }
      }
    }
    compose.waitForIdle()
  }

  /** How [text]'s first paragraph was laid out on screen. */
  private fun direction(text: String): ResolvedTextDirection {
    val layouts = mutableListOf<TextLayoutResult>()
    compose.onNodeWithText(text).fetchSemanticsNode().config.getOrNull(SemanticsActions.GetTextLayoutResult)?.action?.invoke(layouts)
    return layouts.single().getParagraphDirection(0)
  }

  @Test fun aHeadlineThatStartsWithAFigureReadsRightToLeftOnARightToLeftScreen() {
    home(LayoutDirection.Rtl, "1 taf يعمل.", "لا شيء يحتاجك.")
    assertEquals(ResolvedTextDirection.Rtl, direction("1 taf يعمل."))
  }

  @Test fun aNeedsYouLineThatStartsWithTafReadsRightToLeftOnARightToLeftScreen() {
    home(LayoutDirection.Rtl, "لا taf يعمل.", "taf واحد يحتاجك.")
    assertEquals(ResolvedTextDirection.Rtl, direction("taf واحد يحتاجك."))
  }

  /** The same lines on a left-to-right screen stay left to right: the direction is the screen's, not a guess from the words. */
  @Test fun onALeftToRightScreenTheyReadLeftToRight() {
    home(LayoutDirection.Ltr, "2 tafs working.", "Nothing needs you.")
    assertEquals(ResolvedTextDirection.Ltr, direction("2 tafs working."))
    assertEquals(ResolvedTextDirection.Ltr, direction("Nothing needs you."))
  }
}
