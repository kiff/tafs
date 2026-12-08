package bot.tafs.app

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.text.TextLayoutResult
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
 * measures where each paragraph's line sits on the screen, so it fails on that code; the paragraph's direction is the one rule's
 * (RtlLinesFlowTest, DirectedTextTest), not the side's.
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
  private val cases: List<Triple<String, String, String>> =
    bot.tafs.app.kiff.KiffClient.json.parseToJsonElement(java.io.File("../../contracts/flows/rtl-lines.json").readText())
      .jsonObject.getValue("align").jsonObject.getValue("cases").jsonArray.map { it.jsonObject }.map { c ->
        val side = c.getValue("side").jsonPrimitive.content
        require(side == "left" || side == "right") { "a side is left or right: $side" }
        Triple(c.getValue("lang").jsonPrimitive.content, c.getValue("line").jsonPrimitive.content, side)
      }

  private fun direction(language: String) = if (Res.rightToLeft(language)) LayoutDirection.Rtl else LayoutDirection.Ltr

  private fun show(direction: LayoutDirection, content: @androidx.compose.runtime.Composable () -> Unit) {
    RuntimeEnvironment.setQualifiers("w400dp-h3000dp")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent {
      // A card spans the screen, as Coach's do: its lines start at the screen's start, so the measure is the line's own side.
      CompositionLocalProvider(androidx.compose.ui.platform.LocalLayoutDirection provides direction) {
        TafsTheme { androidx.compose.foundation.layout.Column(androidx.compose.ui.Modifier.fillMaxWidth()) { content() } }
      }
    }
    compose.waitForIdle()
  }

  /**
   * The side every paragraph of [text] sits on, on screen: its narrowest line's distance to the screen's left edge against its
   * distance to the right one (a paragraph ends at a bidi class B character, as the shared flow counts them). The paragraph's own
   * reading direction doesn't enter it: under the one rule "aemet.es" reads left to right in Arabic, and still sits at the right.
   */
  private fun laidOut(text: String): List<String> {
    val layouts = mutableListOf<TextLayoutResult>()
    val node = compose.onNodeWithText(text).fetchSemanticsNode()
    node.config.getOrNull(SemanticsActions.GetTextLayoutResult)?.action?.invoke(layouts)
    val layout = layouts.single()
    val screen = compose.onRoot().fetchSemanticsNode().size.width
    val left = node.boundsInRoot.left
    val starts = listOf(0) + text.indices.filter { Character.getDirectionality(text[it]) == Character.DIRECTIONALITY_PARAGRAPH_SEPARATOR }.map { it + 1 }
    return starts.filter { it < text.length }.map { start ->
      val first = layout.getLineForOffset(start)
      val end = text.indices.firstOrNull { it >= start && Character.getDirectionality(text[it]) == Character.DIRECTIONALITY_PARAGRAPH_SEPARATOR } ?: text.length
      val line = (first..layout.getLineForOffset(maxOf(start, end - 1))).minBy { layout.getLineRight(it) - layout.getLineLeft(it) }
      val toLeft = left + layout.getLineLeft(line)
      val toRight = screen - (left + layout.getLineRight(line))
      if (toRight < toLeft) "right" else "left"
    }
  }

  /** Every paragraph of [line] sits on [side], the Latin one in an Arabic line too. */
  private fun assertSide(language: String, line: String, side: String) {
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
    assertSide("ar", "aemet.es", "right")
  }

  /**
   * The side inside a line: a short Latin paragraph over a long Arabic one, on an Arabic screen. The Arabic paragraph wraps, so the
   * line spans the screen and the Latin one shows its own side; it reads left to right (the one rule) and still sits at the right (the
   * flow's `align`: every paragraph on the screen's side). Fails when the app's Text gives the paragraph its direction but not
   * the side (plant: drop `textAlign = side`), as Material's start would put it at the left.
   */
  @Test fun aShortLatinParagraphSitsOnTheScreensSideInsideTheLine() {
    show(LayoutDirection.Rtl) { bot.tafs.app.design.Text(shortOverLong) }
    assertSide("ar", shortOverLong, "right")
  }

  @Test fun onALeftToRightScreenBothParagraphsSitAtTheLeft() {
    show(LayoutDirection.Ltr) { bot.tafs.app.design.Text(shortOverLong) }
    assertSide("en", shortOverLong, "left")
  }

  private val shortOverLong = "OK\u2029" + (1..40).joinToString(" ") { "\u0633\u0644\u0627\u0645" }
}
