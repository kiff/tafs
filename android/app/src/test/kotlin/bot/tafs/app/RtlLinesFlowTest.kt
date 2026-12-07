package bot.tafs.app

import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.push.directed
import java.io.File
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The shared right-to-left line flow (contracts/flows/rtl-lines.json), run against a notification's lines (`directed`): for each
 * case, in its language, every paragraph (split at bidi class B) opens with U+200F exactly when the case marks it, and besides
 * direction marks nothing in the line changes. The flow's `open` cases aren't decided yet, so they aren't run.
 *
 * Fails when a body is marked once as a whole instead of paragraph by paragraph (plant: `directed` without the split), which is
 * what Android did before: an English first paragraph took the Arabic second one's mark.
 */
class RtlLinesFlowTest {
  private val flow = KiffClient.json.parseToJsonElement(File("../../contracts/flows/rtl-lines.json").readText()).jsonObject

  private fun char(code: Int) = String(Character.toChars(code))
  private val rlm = char(0x200F)
  private val marks = setOf(char(0x200E), rlm, char(0x061C))

  private fun withoutMarks(s: String) = marks.fold(s) { acc, m -> acc.replace(m, "") }

  /** The paragraphs of [s], split at every bidi class B character, as the flow counts them. */
  private fun paragraphs(s: String): List<String> {
    val out = mutableListOf<String>()
    var start = 0
    var i = 0
    while (i < s.length) {
      val cp = s.codePointAt(i)
      val n = Character.charCount(cp)
      if (Character.getDirectionality(cp) == Character.DIRECTIONALITY_PARAGRAPH_SEPARATOR) {
        out += s.substring(start, i)
        start = i + n
      }
      i += n
    }
    out += s.substring(start)
    return out
  }

  @Test fun everyCaseOfTheSharedFlowHolds() {
    val cases = flow.getValue("cases").jsonArray.map { it.jsonObject }
    assertTrue("the flow has cases", cases.size >= 15)
    for (c in cases) {
      val id = c.getValue("id").jsonPrimitive.content
      val line = c.getValue("line").jsonPrimitive.content
      val want = c.getValue("marks").jsonArray.map { it.jsonPrimitive.boolean }
      val got = directed(line, c.getValue("lang").jsonPrimitive.content)
      assertEquals("$id: besides direction marks, the line is unchanged", withoutMarks(line), withoutMarks(got))
      val ps = paragraphs(got)
      assertEquals("$id: paragraphs", want.size, ps.size)
      assertEquals("$id: each paragraph's mark", want, ps.map { it.startsWith(rlm) })
    }
  }

  /** A body as Android draws it in `bigText`: the Latin first line stays as written, the Arabic second line reads right to left. */
  @Test fun aBodyWithANewlineMarksEachParagraphByItsOwnLetters() {
    assertEquals("Refunds!\n${rlm}شكرا", directed("Refunds!\nشكرا", "ar"))
  }
}
