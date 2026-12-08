package bot.tafs.app

import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.LayoutDirection
import bot.tafs.app.design.directed
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.Res
import java.io.File
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The app's Text (design/DirectedText.kt) against the shared right-to-left flow (contracts/flows/rtl-lines.json): on a screen
 * whose language reads right to left each paragraph reads right to left exactly when the flow marks it, the line sits on the
 * screen's side, and not one character changes, so what's selected or copied is what was sent.
 *
 * Fails on the version that opened a paragraph with U+200F (the characters test), and on the screen-wide direction it replaced
 * ("Refunds!" then Arabic read as one right-to-left block: the paragraphs test).
 */
class DirectedTextTest {
  private val flow = KiffClient.json.parseToJsonElement(File("../../contracts/flows/rtl-lines.json").readText()).jsonObject
  private val cases = flow.getValue("cases").jsonArray.map { it.jsonObject }

  private fun screen(language: String) = if (Res.rightToLeft(language)) LayoutDirection.Rtl else LayoutDirection.Ltr

  @Test fun noCharacterOfALineChanges() {
    assertTrue("the flow has cases", cases.size >= 15)
    for (c in cases) {
      val line = c.getValue("line").jsonPrimitive.content
      val language = c.getValue("lang").jsonPrimitive.content
      for (align in listOf(TextAlign.Start, TextAlign.Center, TextAlign.End, TextAlign.Unspecified)) {
        assertEquals("${c.getValue("id").jsonPrimitive.content} ($align)", line, directed(AnnotatedString(line), screen(language), align).text)
      }
    }
  }

  @Test fun eachParagraphReadsAsTheFlowMarksIt() {
    for (c in cases) {
      val id = c.getValue("id").jsonPrimitive.content
      val line = c.getValue("line").jsonPrimitive.content
      val language = c.getValue("lang").jsonPrimitive.content
      val marks = c.getValue("marks").jsonArray.map { it.jsonPrimitive.boolean }
      val styles = directed(AnnotatedString(line), screen(language), TextAlign.Start).paragraphStyles.sortedBy { it.start }
      if (line.isEmpty()) { assertTrue("$id: nothing to style", styles.isEmpty()); continue }
      // A line ending at a paragraph separator has an empty last paragraph: nothing is drawn in it, so it has no style.
      val drawn = if (styles.size == marks.size - 1) marks.dropLast(1) else marks
      assertEquals("$id: paragraphs", drawn.size, styles.size)
      val want = if (screen(language) == LayoutDirection.Rtl) drawn.map { if (it) TextDirection.Rtl else TextDirection.Ltr }
      else drawn.map { TextDirection.Content }
      assertEquals("$id: each paragraph's direction", want, styles.map { it.item.textDirection })
      assertEquals("$id: the paragraphs cover the line", line.length, styles.last().end)
    }
  }

  /** A Latin paragraph then an Arabic one, on an Arabic screen: the first reads left to right, the second right to left. */
  @Test fun aLatinParagraphThenAnArabicOne() {
    val styles = directed(AnnotatedString("Refunds!\nشكرا"), LayoutDirection.Rtl, TextAlign.Start).paragraphStyles
    assertEquals(listOf(TextDirection.Ltr, TextDirection.Rtl), styles.sortedBy { it.start }.map { it.item.textDirection })
    assertEquals(listOf(0 to 9, 9 to 13), styles.sortedBy { it.start }.map { it.start to it.end })
  }

  /** The flow's `align`: a start-aligned line sits on the screen's side, every paragraph; centred lines are the caller's own. */
  @Test fun theSideIsTheScreens() {
    val line = AnnotatedString("Refunds!\nشكرا")
    fun sides(screen: LayoutDirection, align: TextAlign) = directed(line, screen, align).paragraphStyles.map { it.item.textAlign }.distinct()
    assertEquals(listOf(TextAlign.Right), sides(LayoutDirection.Rtl, TextAlign.Start))
    assertEquals(listOf(TextAlign.Right), sides(LayoutDirection.Rtl, TextAlign.Unspecified))
    assertEquals(listOf(TextAlign.Left), sides(LayoutDirection.Ltr, TextAlign.Start))
    assertEquals(listOf(TextAlign.Left), sides(LayoutDirection.Rtl, TextAlign.End))
    assertEquals(listOf(TextAlign.Right), sides(LayoutDirection.Ltr, TextAlign.End))
    assertEquals(listOf(TextAlign.Unspecified), sides(LayoutDirection.Rtl, TextAlign.Center))
    assertEquals(listOf(TextAlign.Unspecified), sides(LayoutDirection.Ltr, TextAlign.Justify))
  }

  /** Styled text keeps its spans; text that sets its own paragraph styles is left to them. */
  @Test fun spansStayAndOwnParagraphStylesWin() {
    val bold = AnnotatedString.Builder().apply { pushStyle(SpanStyle(fontWeight = FontWeight.Bold)); append("taf"); pop(); append(" يعمل") }.toAnnotatedString()
    val out = directed(bold, LayoutDirection.Rtl, TextAlign.Start)
    assertEquals(bold.spanStyles, out.spanStyles)
    assertEquals(listOf(TextDirection.Rtl), out.paragraphStyles.map { it.item.textDirection })
    val own = AnnotatedString("x", paragraphStyles = listOf(AnnotatedString.Range(androidx.compose.ui.text.ParagraphStyle(textAlign = TextAlign.Center), 0, 1)))
    assertEquals(own, directed(own, LayoutDirection.Rtl, TextAlign.Start))
  }

  /**
   * Links and annotations come through whole, on both screen directions: a taf's answer links (`MarkdownText`), the welcome's
   * Terms and Privacy, sign-in and the key sheet build linked text and draw it through the app's Text. Fails when `directed`
   * rebuilds the string from its spans alone (every link dropped, so a tap did nothing).
   */
  @Test fun linksAndAnnotationsStay() {
    val linked = AnnotatedString.Builder().apply {
      append("اقرأ ")
      pushLink(LinkAnnotation.Url("https://tafs.bot/terms")); append("Terms"); pop()
      append("\n")
      pushLink(LinkAnnotation.Clickable("answer-link") {}); append("open"); pop()
      append(" ")
      pushStringAnnotation("tag", "value"); append("x"); pop()
    }.toAnnotatedString()
    for (screen in listOf(LayoutDirection.Rtl, LayoutDirection.Ltr)) {
      val out = directed(linked, screen, TextAlign.Start)
      assertEquals("$screen: the text", linked.text, out.text)
      assertEquals("$screen: links", linked.getLinkAnnotations(0, linked.length), out.getLinkAnnotations(0, out.length))
      assertEquals("$screen: string annotations", linked.getStringAnnotations(0, linked.length), out.getStringAnnotations(0, out.length))
      assertEquals("$screen: spans", linked.spanStyles, out.spanStyles)
      assertEquals("$screen: one style per paragraph", 2, out.paragraphStyles.size)
    }
  }
}
