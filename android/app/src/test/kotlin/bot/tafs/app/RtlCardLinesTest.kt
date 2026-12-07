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
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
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

  /**
   * The shared file's `align` cases, read from contracts/flows/rtl-lines.json itself, so a case added there runs here the day it
   * lands: the screen's language, the line, and the side every paragraph of it sits on (right is right to left).
   */
  private val cases: List<Triple<String, String, ResolvedTextDirection>> =
    bot.tafs.app.kiff.KiffClient.json.parseToJsonElement(java.io.File("../../contracts/flows/rtl-lines.json").readText())
      .jsonObject.getValue("align").jsonObject.getValue("cases").jsonArray.map { it.jsonObject }.map { c ->
        val side = c.getValue("side").jsonPrimitive.content
        Triple(c.getValue("lang").jsonPrimitive.content, c.getValue("line").jsonPrimitive.content, if (side == "right") ResolvedTextDirection.Rtl else ResolvedTextDirection.Ltr)
      }

  private fun direction(language: String) = if (Res.rightToLeft(language)) LayoutDirection.Rtl else LayoutDirection.Ltr

  private fun show(direction: LayoutDirection, content: @androidx.compose.runtime.Composable () -> Unit) {
    RuntimeEnvironment.setQualifiers("w400dp-h3000dp")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent {
      CompositionLocalProvider(androidx.compose.ui.platform.LocalLayoutDirection provides direction) { TafsTheme { content() } }
    }
    compose.waitForIdle()
  }

  /**
   * How every paragraph of [text] was laid out on screen, one direction each, read at each paragraph's first character (a
   * paragraph ends at a bidi class B character, as the shared flow counts them).
   */
  private fun laidOut(text: String): List<ResolvedTextDirection> {
    val layouts = mutableListOf<TextLayoutResult>()
    compose.onNodeWithText(text).fetchSemanticsNode().config.getOrNull(SemanticsActions.GetTextLayoutResult)?.action?.invoke(layouts)
    val layout = layouts.single()
    val starts = listOf(0) + text.indices.filter { Character.getDirectionality(text[it]) == Character.DIRECTIONALITY_PARAGRAPH_SEPARATOR }.map { it + 1 }
    return starts.filter { it < text.length }.map { layout.getParagraphDirection(it) }
  }

  /** Every paragraph of [line] sits on [side], the Latin one in an Arabic line too. */
  private fun assertSide(language: String, line: String, side: ResolvedTextDirection) {
    val got = laidOut(line)
    assertEquals("$language: $line (${got.size} paragraphs)", List(got.size) { side }, got)
  }

  /** KIFF's words on an access approval card: every case, each line in the screen's direction. */
  @Test fun anAccessCardsLinesSitOnTheScreensSide() {
    val rtl = cases.filter { direction(it.first) == LayoutDirection.Rtl }
    show(LayoutDirection.Rtl) { ProfileWordsLines(ProfileWords("p", "w", rtl.map { WordLine(op = "open_page", kind = "does", text = it.second) })) }
    rtl.forEach { (language, line, side) -> assertSide(language, line, side) }
  }

  @Test fun inALeftToRightLanguageTheyReadLeftToRight() {
    val ltr = cases.filter { direction(it.first) == LayoutDirection.Ltr }
    show(LayoutDirection.Ltr) { ProfileWordsLines(ProfileWords("p", "w", ltr.map { WordLine(op = "open_page", kind = "does", text = it.second) })) }
    ltr.forEach { (language, line, side) -> assertSide(language, line, side) }
  }

  /** A site the person typed as their answer sits at the right in Arabic, as an Arabic answer does (177 on an Arabic phone). */
  @Test fun aLatinAnswerSitsOnTheScreensSide() {
    show(LayoutDirection.Rtl) { QuestionsCard(SetupComponent(type = "questions", id = "q1"), answered = "aemet.es", error = null, onAnswer = { _, _, _ -> }) }
    assertSide("ar", "aemet.es", ResolvedTextDirection.Rtl)
  }
}
