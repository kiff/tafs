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
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.ProfileWords
import bot.tafs.app.kiff.SetupComponent
import bot.tafs.app.kiff.WordLine
import bot.tafs.app.model.Res
import bot.tafs.app.views.ProfileWordsLines
import bot.tafs.app.views.QuestionsCard
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Which side a card's line sits on (the shared rtl-lines flow's `align` cases, tafs#2979): the screen's language decides, never the
 * line's own letters. 177 on an Arabic phone laid out an access card's tool line that opens with Latin words left to right, its
 * parts out of order, and drew a site typed as an answer at the left edge while an Arabic answer sat at the right. Each test
 * reads the paragraph's direction from the line's own text layout, so it fails on that code.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class RtlCardLinesTest {
  @get:Rule val compose = createComposeRule()

  /** The shared file's `align` cases: the screen's language, the line, and the side it sits on. */
  private val cases = listOf(
    Triple("ar", "aemet.es", ResolvedTextDirection.Rtl),
    Triple("ar", "أوافق", ResolvedTextDirection.Rtl),
    Triple("ar", "Open a page: يفتح صفحات على aemet.es.", ResolvedTextDirection.Rtl),
    Triple("he", "20 calls a day", ResolvedTextDirection.Rtl),
    Triple("ur", "Invoice-bot", ResolvedTextDirection.Rtl),
    Triple("en", "ملخص طقس مدريد", ResolvedTextDirection.Ltr),
    Triple("fr", "aemet.es", ResolvedTextDirection.Ltr),
  )

  private fun direction(language: String) = if (Res.rightToLeft(language)) LayoutDirection.Rtl else LayoutDirection.Ltr

  private fun show(direction: LayoutDirection, content: @androidx.compose.runtime.Composable () -> Unit) {
    RuntimeEnvironment.setQualifiers("w400dp-h3000dp")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent {
      CompositionLocalProvider(androidx.compose.ui.platform.LocalLayoutDirection provides direction) { TafsTheme { content() } }
    }
    compose.waitForIdle()
  }

  /** How [text]'s first paragraph was laid out on screen. */
  private fun laidOut(text: String): ResolvedTextDirection {
    val layouts = mutableListOf<TextLayoutResult>()
    compose.onNodeWithText(text).fetchSemanticsNode().config.getOrNull(SemanticsActions.GetTextLayoutResult)?.action?.invoke(layouts)
    return layouts.single().getParagraphDirection(0)
  }

  /** KIFF's words on an access approval card: every case, each line in the screen's direction. */
  @Test fun anAccessCardsLinesSitOnTheScreensSide() {
    val rtl = cases.filter { direction(it.first) == LayoutDirection.Rtl }
    show(LayoutDirection.Rtl) { ProfileWordsLines(ProfileWords("p", "w", rtl.map { WordLine(op = "open_page", kind = "does", text = it.second) })) }
    rtl.forEach { (language, line, side) -> assertEquals("$language: $line", side, laidOut(line)) }
  }

  @Test fun inALeftToRightLanguageTheyReadLeftToRight() {
    val ltr = cases.filter { direction(it.first) == LayoutDirection.Ltr }
    show(LayoutDirection.Ltr) { ProfileWordsLines(ProfileWords("p", "w", ltr.map { WordLine(op = "open_page", kind = "does", text = it.second) })) }
    ltr.forEach { (language, line, side) -> assertEquals("$language: $line", side, laidOut(line)) }
  }

  /** A site the person typed as their answer sits at the right in Arabic, as an Arabic answer does (desktop-macos's 177 run). */
  @Test fun aLatinAnswerSitsOnTheScreensSide() {
    show(LayoutDirection.Rtl) { QuestionsCard(SetupComponent(type = "questions", id = "q1"), answered = "aemet.es", error = null, onAnswer = { _, _, _ -> }) }
    assertEquals(ResolvedTextDirection.Rtl, laidOut("aemet.es"))
  }
}
